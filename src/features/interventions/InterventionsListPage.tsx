import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Columns3,
  List,
  Map as MapIcon,
  Plus,
  Search,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import { Alert, Button, EmptyState, ErrorState, Skeleton } from '../../components/ui';
import type { F16InterventionSummary, F16Stage } from '../../server/interventions/interventionTypes';
import {
  VALID_F16_CATEGORIES,
  VALID_F16_STAGES,
  VALID_F16_VERIFICATION_STATES,
} from '../../server/interventions/interventionTypes';
import { categoryLabel, stageLabel, verificationLabel } from './interventionLogic';
import { listInterventions, type InterventionListResponse } from './interventionService';
import {
  InterventionsCoordinateMap,
  StageBadge,
  VerificationBadge,
} from './InterventionComponents';

type ViewMode = 'table' | 'board' | 'map';

const BOARD_STAGES: F16Stage[] = ['DRAFT', 'PROPOSED', 'APPROVED', 'IN_PROGRESS', 'PAUSED', 'COMPLETED'];

export const InterventionsListPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const navigate = useNavigate();
  const { firebaseUid, isDemoMode, emailVerified } = useAuth();
  const { isShowcaseDemo } = useShowcaseDemo();
  const isVerifiedCloud = isShowcaseDemo || (Boolean(firebaseUid) && !isDemoMode && emailVerified);

  const [viewMode, setViewMode] = useState<ViewMode>('table');
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [areaFilter, setAreaFilter] = useState('');
  const [verificationFilter, setVerificationFilter] = useState('');
  const [involvedOnly, setInvolvedOnly] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<InterventionListResponse | null>(null);

  const load = useCallback(async () => {
    if (!isVerifiedCloud) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await listInterventions({
        q: search.trim() || undefined,
        stage: stageFilter || undefined,
        category: categoryFilter || undefined,
        area: areaFilter || undefined,
        verification: verificationFilter || undefined,
        involvedOnly,
        limit: 100,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load interventions.');
    } finally {
      setLoading(false);
    }
  }, [isVerifiedCloud, search, stageFilter, categoryFilter, areaFilter, verificationFilter, involvedOnly]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [load]);

  const items = data?.items ?? [];
  const hasFilters = Boolean(
    search.trim() || stageFilter || categoryFilter || areaFilter || verificationFilter || involvedOnly,
  );

  const clearFilters = () => {
    setSearch('');
    setStageFilter('');
    setCategoryFilter('');
    setAreaFilter('');
    setVerificationFilter('');
    setInvolvedOnly(false);
  };

  const openDetail = (id: string) => {
    navigate(`/app/interventions/${encodeURIComponent(id)}`);
  };

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-5 pb-12">
        {/* Header & Primary Action */}
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 border-b border-[var(--color-border-subtle)] pb-4">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
              Evidence → Plan → Action → Outcome → Verification
            </p>
            <h2 className="type-heading-l text-[var(--color-text-primary)]">
              Environmental Intervention Tracker
            </h2>
            <p className="type-body-s text-[var(--color-text-secondary)] max-w-2xl">
              Track environmental actions from linked evidence through approval, field milestones, before/after indicators, and independent community verification.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="secondary"
              size="md"
              leadingIcon={<RefreshCw className="h-4 w-4" />}
              onClick={() => void load()}
              disabled={loading}
            >
              Refresh
            </Button>
            <Button
              variant="primary"
              size="md"
              leadingIcon={<Plus className="h-4 w-4" />}
              onClick={() => navigate('/app/interventions/new')}
            >
              New intervention
            </Button>
          </div>
        </div>

        {/* Summary KPIs */}
        {data && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)]">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                Total Matching
              </div>
              <div className="text-2xl font-bold text-[var(--color-text-primary)] tabular-nums-lining mt-1">
                {data.total}
              </div>
            </div>
            <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)]">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                In Progress
              </div>
              <div className="text-2xl font-bold text-amber-800 tabular-nums-lining mt-1">
                {data.facets.stages['IN_PROGRESS'] ?? 0}
              </div>
            </div>
            <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)]">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                Completed (Unverified / Total)
              </div>
              <div className="text-2xl font-bold text-[var(--color-text-primary)] tabular-nums-lining mt-1">
                {data.facets.stages['COMPLETED'] ?? 0}
              </div>
            </div>
            <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)]">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                Community-Verified
              </div>
              <div className="text-2xl font-bold text-emerald-800 tabular-nums-lining mt-1">
                {data.facets.verifications['COMMUNITY_VERIFIED'] ?? 0}
              </div>
            </div>
          </div>
        )}

        {/* Filter Bar + View Switcher */}
        <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="h-4 w-4 text-[var(--color-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title, problem, action, location, or evidence ID..."
                aria-label="Search interventions"
                className="w-full h-10 pl-9 pr-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)] text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-action-primary)]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={stageFilter}
                onChange={(e) => setStageFilter(e.target.value)}
                aria-label="Filter by stage"
                className="h-10 px-2.5 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)] text-[var(--color-text-primary)]"
              >
                <option value="">All stages</option>
                {VALID_F16_STAGES.map((st) => (
                  <option key={st} value={st}>
                    {stageLabel(st)}
                  </option>
                ))}
              </select>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter by category"
                className="h-10 px-2.5 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)] text-[var(--color-text-primary)]"
              >
                <option value="">All categories</option>
                {VALID_F16_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {categoryLabel(c)}
                  </option>
                ))}
              </select>

              <select
                value={verificationFilter}
                onChange={(e) => setVerificationFilter(e.target.value)}
                aria-label="Filter by verification state"
                className="h-10 px-2.5 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)] text-[var(--color-text-primary)]"
              >
                <option value="">All verification states</option>
                {VALID_F16_VERIFICATION_STATES.map((v) => (
                  <option key={v} value={v}>
                    {verificationLabel(v)}
                  </option>
                ))}
              </select>

              {(data?.facets.areas.length ?? 0) > 0 && (
                <select
                  value={areaFilter}
                  onChange={(e) => setAreaFilter(e.target.value)}
                  aria-label="Filter by area"
                  className="h-10 px-2.5 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)] text-[var(--color-text-primary)] max-w-[180px]"
                >
                  <option value="">All areas</option>
                  {data?.facets.areas.map((area) => (
                    <option key={area} value={area}>
                      {area}
                    </option>
                  ))}
                </select>
              )}

              <label className="inline-flex items-center gap-2 h-10 px-3 text-sm rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-raised)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={involvedOnly}
                  onChange={(e) => setInvolvedOnly(e.target.checked)}
                  className="accent-[var(--color-action-primary)]"
                />
                <span>I&apos;m involved</span>
              </label>

              {hasFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="h-10 px-2.5 text-xs font-medium text-[var(--color-link)] hover:underline underline-offset-4"
                >
                  Clear filters
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-[var(--color-border-subtle)]">
            <span className="text-xs text-[var(--color-text-muted)]">
              Showing {items.length} of {data?.total ?? 0} intervention(s) · Stage and verification are tracked separately.
            </span>
            <div className="flex items-center gap-1" role="group" aria-label="View mode">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                aria-pressed={viewMode === 'table'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-[var(--radius-xs)] border ${
                  viewMode === 'table'
                    ? 'bg-[var(--color-action-primary)] text-[var(--color-action-primary-text)] border-[var(--color-action-primary)]'
                    : 'bg-[var(--color-bg-raised)] text-[var(--color-text-secondary)] border-[var(--color-border-control)]'
                }`}
              >
                <List className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Table</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('board')}
                aria-pressed={viewMode === 'board'}
                className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-[var(--radius-xs)] border ${
                  viewMode === 'board'
                    ? 'bg-[var(--color-action-primary)] text-[var(--color-action-primary-text)] border-[var(--color-action-primary)]'
                    : 'bg-[var(--color-bg-raised)] text-[var(--color-text-secondary)] border-[var(--color-border-control)]'
                }`}
              >
                <Columns3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Board</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('map')}
                aria-pressed={viewMode === 'map'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-[var(--radius-xs)] border ${
                  viewMode === 'map'
                    ? 'bg-[var(--color-action-primary)] text-[var(--color-action-primary-text)] border-[var(--color-action-primary)]'
                    : 'bg-[var(--color-bg-raised)] text-[var(--color-text-secondary)] border-[var(--color-border-control)]'
                }`}
              >
                <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Map</span>
              </button>
            </div>
          </div>
        </div>

        {/* Content Area */}
        {loading ? (
          <Skeleton shape="table" label="Loading interventions" />
        ) : !isVerifiedCloud ? (
          <Alert
            tone="info"
            title="Verified cloud sign-in required for intervention records"
            message="Environmental intervention proposals, milestones, and community verification records are stored in the authenticated EcoSphere backend. Sign in with a verified Firebase account to view or manage interventions."
            action={{ label: 'Sign in', onClick: () => navigate('/sign-in?returnTo=/app/interventions') }}
          />
        ) : error ? (
          <ErrorState
            kind="server"
            title="Could not load interventions"
            message={error}
            onRetry={() => void load()}
          />
        ) : items.length === 0 ? (
          <EmptyState
            variant="page"
            icon={hasFilters ? 'search' : 'contour'}
            title={hasFilters ? 'No matching interventions' : 'No interventions proposed yet'}
            reason={
              hasFilters
                ? 'Try clearing or loosening your stage, category, area, or involvement filters.'
                : 'Turn verified environmental evidence into planned action, field milestones, and measurable outcomes.'
            }
            action={{
              label: hasFilters ? 'Clear filters' : 'New intervention',
              onClick: hasFilters ? clearFilters : () => navigate('/app/interventions/new'),
            }}
            secondaryAction={
              hasFilters
                ? { label: 'New intervention', onClick: () => navigate('/app/interventions/new') }
                : undefined
            }
          />
        ) : viewMode === 'map' ? (
          <InterventionsCoordinateMap items={items} onOpen={openDetail} />
        ) : viewMode === 'board' ? (
          <div className="hidden md:grid grid-cols-3 xl:grid-cols-6 gap-3 items-start">
            {BOARD_STAGES.map((st) => {
              const colItems = items.filter((i) => i.stage === st);
              return (
                <div
                  key={st}
                  className="rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/50 p-2.5 space-y-2.5 min-h-[200px]"
                >
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--color-text-secondary)]">
                      {stageLabel(st)}
                    </span>
                    <span className="text-[11px] font-mono text-[var(--color-text-muted)]">
                      {colItems.length}
                    </span>
                  </div>
                  {colItems.length === 0 ? (
                    <p className="text-[11px] text-[var(--color-text-muted)] px-1 py-4">None</p>
                  ) : (
                    colItems.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => openDetail(item.id)}
                        className="w-full text-left p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] hover:border-[var(--color-action-primary)] transition-colors space-y-2"
                      >
                        <div className="text-xs font-semibold text-[var(--color-text-primary)] line-clamp-2">
                          {item.title}
                        </div>
                        <div className="text-[11px] text-[var(--color-text-secondary)] truncate">
                          {categoryLabel(item.category)} · {item.locationLabel}
                        </div>
                        <VerificationBadge state={item.verificationState} />
                        <div className="flex items-center justify-between text-[10px] text-[var(--color-text-muted)] tabular-nums-lining pt-1 border-t border-[var(--color-border-subtle)]">
                          <span>
                            {item.milestonesCompleted}/{item.milestonesTotal} milestones
                          </span>
                          {item.milestonesOverdue > 0 && (
                            <span className="text-rose-700 font-semibold">
                              {item.milestonesOverdue} overdue
                            </span>
                          )}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)]">
              <table className="w-full text-left border-collapse text-sm">
                <thead className="bg-[var(--color-bg-sunken)] text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)] border-b border-[var(--color-border-subtle)]">
                  <tr>
                    <th className="px-4 py-3">Intervention</th>
                    <th className="px-3 py-3">Category</th>
                    <th className="px-3 py-3">Area</th>
                    <th className="px-3 py-3">Stage</th>
                    <th className="px-3 py-3">Verification</th>
                    <th className="px-3 py-3">Milestones</th>
                    <th className="px-3 py-3">Lead</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border-subtle)]">
                  {items.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => openDetail(item.id)}
                      className="hover:bg-[var(--color-bg-sunken)]/50 cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[var(--color-text-primary)]">{item.title}</div>
                        <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-[var(--color-text-muted)]">
                          <span className="font-mono">{item.id}</span>
                          {item.hasMissingBaseline && (
                            <span className="inline-flex items-center gap-1 text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-[var(--radius-xs)] font-medium">
                              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                              No baseline
                            </span>
                          )}
                          {item.milestonesOverdue > 0 && (
                            <span className="text-rose-700 font-semibold">
                              {item.milestonesOverdue} overdue
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-xs text-[var(--color-text-secondary)] whitespace-nowrap">
                        {categoryLabel(item.category)}
                      </td>
                      <td className="px-3 py-3 text-xs text-[var(--color-text-secondary)] max-w-[160px] truncate">
                        {item.locationLabel}
                      </td>
                      <td className="px-3 py-3">
                        <StageBadge stage={item.stage} />
                      </td>
                      <td className="px-3 py-3">
                        <VerificationBadge state={item.verificationState} />
                      </td>
                      <td className="px-3 py-3 text-xs tabular-nums-lining text-[var(--color-text-secondary)] whitespace-nowrap">
                        {item.milestonesCompleted} / {item.milestonesTotal}
                      </td>
                      <td className="px-3 py-3 text-xs text-[var(--color-text-secondary)] whitespace-nowrap">
                        {item.leadDisplay}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="md:hidden space-y-3">
              {items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => openDetail(item.id)}
                  className="w-full text-left p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] space-y-2.5"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StageBadge stage={item.stage} />
                    <VerificationBadge state={item.verificationState} />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-[var(--color-text-primary)]">{item.title}</div>
                    <div className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                      {categoryLabel(item.category)} · {item.locationLabel}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--color-text-muted)] tabular-nums-lining pt-2 border-t border-[var(--color-border-subtle)]">
                    <span>Lead: {item.leadDisplay}</span>
                    <span>
                      {item.milestonesCompleted}/{item.milestonesTotal} milestones
                      {item.milestonesOverdue > 0 ? ` · ${item.milestonesOverdue} overdue` : ''}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
};
