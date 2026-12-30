import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ClipboardCheck,
  Clock,
  FileEdit,
  FilterX,
  MapPin,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../app/authContext';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import { DataProvenanceLabel } from '../../components/data/DataProvenanceLabel';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Panel,
  SearchField,
  Select,
  useToast,
} from '../../components/ui';
import type { CommunityReportRecord, EnvironmentalCategory } from '../../data/types';
import {
  REPORT_AREA_PRESETS,
  REPORT_CATEGORIES,
  getReportCategoryMeta,
} from './reportCatalog';
import {
  DEFAULT_REPORT_EXPLORER_QUERY,
  type NormalizedReportStage,
  type ReportExplorerQuery,
  type ReportScopeFilter,
  type ReportSortKey,
  type ReportViewerContext,
  isDraftStatus,
  isNeedsMoreInfoStatus,
  isReviewerOrAdmin,
  normalizeReportStatus,
} from './reportLifecycle';
import { getReportingIntegrationStatuses } from './reportProviders';
import { ReportStatusBadge } from './ReportStatusBadge';
import { defaultReportService } from './reportService';

function parseExplorerQuery(
  searchParams: URLSearchParams,
  isDraftsMode: boolean,
): ReportExplorerQuery {
  const rawScope = searchParams.get('scope') as ReportScopeFilter | null;
  const scope: ReportScopeFilter = isDraftsMode
    ? 'my_drafts'
    : rawScope &&
        ['all_visible', 'my_reports', 'my_drafts', 'needs_my_action'].includes(rawScope)
      ? rawScope
      : DEFAULT_REPORT_EXPLORER_QUERY.scope;

  const rawCategory = searchParams.get('category');
  const category =
    rawCategory && REPORT_CATEGORIES.some((c) => c.id === rawCategory)
      ? (rawCategory as EnvironmentalCategory)
      : 'all';

  const rawStatus = searchParams.get('status') as NormalizedReportStage | null;
  const validStatuses: NormalizedReportStage[] = [
    'DRAFT',
    'SUBMITTED',
    'UNDER_REVIEW',
    'ADDITIONAL_INFORMATION_REQUESTED',
    'RESUBMITTED',
    'VERIFIED',
    'REJECTED',
    'DUPLICATE',
    'WITHDRAWN',
  ];
  const status =
    isDraftsMode
      ? 'DRAFT'
      : rawStatus && validStatuses.includes(rawStatus)
        ? rawStatus
        : 'all';

  const rawSort = searchParams.get('sort') as ReportSortKey | null;
  const sortBy: ReportSortKey =
    rawSort && ['newest', 'oldest', 'title_az', 'status'].includes(rawSort)
      ? rawSort
      : 'newest';

  const pageNum = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1);

  return {
    search: searchParams.get('q') ?? '',
    scope,
    category,
    status,
    areaCode: searchParams.get('area') ?? 'all',
    dateFrom: searchParams.get('from') ?? '',
    dateTo: searchParams.get('to') ?? '',
    sortBy,
    page: pageNum,
    pageSize: DEFAULT_REPORT_EXPLORER_QUERY.pageSize,
  };
}

export interface ReportExplorerPageProps {
  routeMeta: RouteMeta;
  mode?: 'explorer' | 'drafts';
}

export const ReportExplorerPage: React.FC<ReportExplorerPageProps> = ({
  routeMeta,
  mode = 'explorer',
}) => {
  const { isAuthenticated, firebaseUid, isDemoMode, personaKey, roles, profile, providerCapabilities } = useAuth();
  const { pushToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const isDraftsMode = mode === 'drafts';

  const viewer: ReportViewerContext = useMemo(
    () => ({
      isAuthenticated,
      personaKey,
      roles,
      displayName: profile.displayName,
    }),
    [isAuthenticated, personaKey, roles, profile.displayName],
  );

  const [revision, setRevision] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [discardTarget, setDiscardTarget] = useState<CommunityReportRecord | null>(null);
  const [discardBusy, setDiscardBusy] = useState(false);

  useEffect(() => {
    const unsub = defaultReportService.subscribe(() => {
      setRevision((r) => r + 1);
    });
    return unsub;
  }, []);

  const query = useMemo(
    () => parseExplorerQuery(searchParams, isDraftsMode),
    [searchParams, isDraftsMode],
  );

  const listing = useMemo(() => {
    try {
      setLoadError(null);
      return defaultReportService.listReports(viewer, query);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to read local reports.');
      return {
        items: [] as CommunityReportRecord[],
        totalCount: 0,
        page: 1,
        totalPages: 1,
        draftsCount: 0,
        needsInfoCount: 0,
        myReportsCount: 0,
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer, query, revision]);

  const updateQuery = useCallback(
    (patch: Partial<ReportExplorerQuery>) => {
      const next: ReportExplorerQuery = {
        ...query,
        ...patch,
        page: patch.page !== undefined ? patch.page : 1,
      };
      const p = new URLSearchParams();
      if (next.search.trim()) p.set('q', next.search);
      if (!isDraftsMode && next.scope !== DEFAULT_REPORT_EXPLORER_QUERY.scope) {
        p.set('scope', next.scope);
      }
      if (next.category !== 'all') p.set('category', next.category);
      if (!isDraftsMode && next.status !== 'all') p.set('status', next.status);
      if (next.areaCode !== 'all') p.set('area', next.areaCode);
      if (next.dateFrom) p.set('from', next.dateFrom);
      if (next.dateTo) p.set('to', next.dateTo);
      if (next.sortBy !== DEFAULT_REPORT_EXPLORER_QUERY.sortBy) p.set('sort', next.sortBy);
      if (next.page > 1) p.set('page', String(next.page));
      setSearchParams(p, { replace: true });
    },
    [isDraftsMode, query, setSearchParams],
  );

  const clearFilters = useCallback(() => {
    setSearchParams(new URLSearchParams(), { replace: true });
  }, [setSearchParams]);

  const handleConfirmDiscard = async () => {
    if (!discardTarget) return;
    setDiscardBusy(true);
    const res = await defaultReportService.discardDraft(discardTarget.id, viewer);
    setDiscardBusy(false);
    setDiscardTarget(null);
    if (!res.ok) {
      pushToast({ tone: 'error', message: res.error.message });
      return;
    }
    pushToast({ tone: 'info', message: 'Draft discarded and associated local blobs removed.' });
  };

  const canReview = isReviewerOrAdmin(roles);
  const integrationStatuses = useMemo(
    () =>
      getReportingIntegrationStatuses({
        hasIndexedDb: typeof window !== 'undefined' && 'indexedDB' in window,
        firebaseConfigured: providerCapabilities.isConfigured && Boolean(firebaseUid) && !isDemoMode,
      }),
    [providerCapabilities.isConfigured, firebaseUid, isDemoMode],
  );

  const hasActiveFilters =
    Boolean(query.search.trim()) ||
    (!isDraftsMode && query.scope !== 'all_visible') ||
    query.category !== 'all' ||
    (!isDraftsMode && query.status !== 'all') ||
    query.areaCode !== 'all' ||
    Boolean(query.dateFrom) ||
    Boolean(query.dateTo);

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6">
        {/* Top Action & Navigation Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {!isDraftsMode ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant={query.scope === 'all_visible' ? 'primary' : 'secondary'}
                  onClick={() => updateQuery({ scope: 'all_visible', status: 'all' })}
                >
                  All visible reports
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={query.scope === 'my_reports' ? 'primary' : 'secondary'}
                  onClick={() => updateQuery({ scope: 'my_reports', status: 'all' })}
                >
                  My reports ({listing.myReportsCount})
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={query.scope === 'needs_my_action' ? 'primary' : 'secondary'}
                  onClick={() => updateQuery({ scope: 'needs_my_action', status: 'all' })}
                >
                  Needs follow-up ({listing.needsInfoCount})
                </Button>
                <Link to="/app/reports/drafts">
                  <Button type="button" size="sm" variant="tertiary" leadingIcon={<FileEdit className="h-3.5 w-3.5" />}>
                    Drafts ({listing.draftsCount})
                  </Button>
                </Link>
              </>
            ) : (
              <Link to="/app/reports">
                <Button type="button" size="sm" variant="secondary">
                  Back to all community reports
                </Button>
              </Link>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canReview && (
              <Link to="/app/reports/review">
                <Button
                  type="button"
                  size="md"
                  variant="secondary"
                  leadingIcon={<ClipboardCheck className="h-4 w-4" />}
                >
                  Reviewer Queue
                </Button>
              </Link>
            )}
            <Link to="/app/reports/new">
              <Button
                type="button"
                size="md"
                variant="primary"
                leadingIcon={<Plus className="h-4 w-4" />}
              >
                New observation report
              </Button>
            </Link>
          </div>
        </div>

        {/* Filter Toolbar */}
        <Panel
          title={isDraftsMode ? 'Filter local drafts' : 'Search & filter community reports'}
          actions={
            hasActiveFilters ? (
              <Button
                type="button"
                size="sm"
                variant="tertiary"
                leadingIcon={<FilterX className="h-3.5 w-3.5" />}
                onClick={clearFilters}
              >
                Clear filters
              </Button>
            ) : undefined
          }
        >
          <div className="space-y-4">
            <p className="type-body-s text-[var(--color-text-secondary)]">
              Filters apply directly to locally stored citizen drafts, baseline sample observations, and reviewer updates.
            </p>
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-6">
              <div className="lg:col-span-2">
                <SearchField
                  label="Search reports"
                  value={query.search}
                  onChange={(val) => updateQuery({ search: val })}
                  placeholder="Search title, description, area, or ID..."
                />
              </div>

              <Select
                label="Category"
                value={query.category}
                onChange={(e) =>
                  updateQuery({ category: e.target.value as 'all' | EnvironmentalCategory })
                }
                options={[
                  { value: 'all', label: 'All categories' },
                  ...REPORT_CATEGORIES.map((c) => ({ value: c.id, label: c.label })),
                ]}
              />

              {!isDraftsMode && (
                <Select
                  label="Lifecycle status"
                  value={query.status}
                  onChange={(e) =>
                    updateQuery({ status: e.target.value as 'all' | NormalizedReportStage })
                  }
                  options={[
                    { value: 'all', label: 'All statuses' },
                    { value: 'SUBMITTED', label: 'Submitted' },
                    { value: 'UNDER_REVIEW', label: 'Under review' },
                    { value: 'ADDITIONAL_INFORMATION_REQUESTED', label: 'Additional info requested' },
                    { value: 'RESUBMITTED', label: 'Resubmitted' },
                    { value: 'VERIFIED', label: 'Community-verified' },
                    { value: 'REJECTED', label: 'Rejected' },
                    { value: 'DUPLICATE', label: 'Duplicate' },
                    { value: 'WITHDRAWN', label: 'Withdrawn' },
                  ]}
                />
              )}

              <Select
                label="Area zone"
                value={query.areaCode}
                onChange={(e) => updateQuery({ areaCode: e.target.value })}
                options={[
                  { value: 'all', label: 'All areas' },
                  ...REPORT_AREA_PRESETS.map((a) => ({ value: a.areaCode, label: a.label })),
                ]}
              />

              <Select
                label="Sort order"
                value={query.sortBy}
                onChange={(e) => updateQuery({ sortBy: e.target.value as ReportSortKey })}
                options={[
                  { value: 'newest', label: 'Most recently updated' },
                  { value: 'oldest', label: 'Oldest observation date' },
                  { value: 'title_az', label: 'Title A–Z' },
                  { value: 'status', label: 'Lifecycle status' },
                ]}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 pt-3 border-t border-[var(--color-border-subtle)]">
              <div>
                <label className="block type-label text-[var(--color-text-secondary)] mb-1">
                  Observed from
                </label>
                <input
                  type="date"
                  value={query.dateFrom}
                  onChange={(e) => updateQuery({ dateFrom: e.target.value })}
                  className="w-full min-h-[40px] px-3 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s text-[var(--color-text-primary)]"
                />
              </div>
              <div>
                <label className="block type-label text-[var(--color-text-secondary)] mb-1">
                  Observed through
                </label>
                <input
                  type="date"
                  value={query.dateTo}
                  onChange={(e) => updateQuery({ dateTo: e.target.value })}
                  className="w-full min-h-[40px] px-3 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s text-[var(--color-text-primary)]"
                />
              </div>
              <div className="sm:col-span-2 flex items-end justify-between gap-2 text-[var(--color-text-muted)] type-body-s">
                <span>
                  Showing <strong>{listing.items.length}</strong> of <strong>{listing.totalCount}</strong>{' '}
                  {isDraftsMode ? 'draft(s)' : 'matching report(s)'}. All public pins apply privacy masking.
                </span>
              </div>
            </div>
          </div>
        </Panel>

        {/* Results Feed */}
        {loadError ? (
          <ErrorState
            title="Could not load citizen reports"
            message={loadError}
            onRetry={() => setRevision((r) => r + 1)}
          />
        ) : listing.items.length === 0 ? (
          <Panel>
            <EmptyState
              title={
                isDraftsMode
                  ? 'No saved report drafts'
                  : 'No community reports match these filters'
              }
              reason={
                isDraftsMode
                  ? 'Start an environmental observation report and your progress will autosave locally here until you submit or discard it.'
                  : 'Adjust search terms, widen the date range, or create a new citizen observation report.'
              }
              action={{
                label: 'New observation report',
                onClick: () => window.location.assign('/app/reports/new'),
              }}
              secondaryAction={
                hasActiveFilters
                  ? {
                      label: 'Reset filters',
                      onClick: clearFilters,
                    }
                  : undefined
              }
            />
          </Panel>
        ) : (
          <div className="space-y-3">
            {listing.items.map((rep) => {
              const catMeta = getReportCategoryMeta(rep.category);
              const draft = isDraftStatus(rep.status);
              const needsAction =
                rep.ownerPersonaKey === personaKey && isNeedsMoreInfoStatus(rep.status);
              const isOwn = rep.ownerPersonaKey === personaKey;

              return (
                <article
                  key={rep.id}
                  className="rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-4 sm:p-5 space-y-3 hover:border-[var(--color-border-strong)] transition-colors"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <ReportStatusBadge status={rep.status} />
                        <Badge text={catMeta.label} tone="neutral" size="sm" />
                        {rep.subcategory && (
                          <Badge text={rep.subcategory} tone="neutral" size="sm" />
                        )}
                        {isOwn && <Badge text="Your report" tone="info" size="sm" />}
                        {rep.potentialDuplicates && rep.potentialDuplicates.length > 0 && (
                          <Badge
                            text={`${rep.potentialDuplicates.length} duplicate match(es)`}
                            tone="warning"
                            size="sm"
                          />
                        )}
                        <DataProvenanceLabel
                          provenance={{
                            origin: rep.origin,
                            sourceName: rep.sourceName,
                            observedAt: rep.observedAt,
                            isDemo: rep.isDemo,
                            isSimulated: rep.isSimulated,
                            quality: rep.quality,
                            reviewState: rep.reviewState,
                          }}
                          size="sm"
                        />
                      </div>

                      <h2 className="type-heading-s text-[var(--color-text-primary)]">
                        <Link
                          to={draft ? `/app/reports/${rep.id}/edit` : `/app/reports/${rep.id}`}
                          className="hover:underline underline-offset-4"
                        >
                          {rep.title}
                        </Link>
                      </h2>

                      <p className="type-body-s text-[var(--color-text-secondary)] line-clamp-2 max-w-[78ch]">
                        {rep.description || 'No description entered in this draft yet.'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {draft && isOwn ? (
                        <>
                          <Link to={`/app/reports/${rep.id}/edit`}>
                            <Button
                              type="button"
                              size="sm"
                              variant="primary"
                              leadingIcon={<FileEdit className="h-3.5 w-3.5" />}
                            >
                              Resume draft
                            </Button>
                          </Link>
                          <Button
                            type="button"
                            size="sm"
                            variant="tertiary"
                            leadingIcon={<Trash2 className="h-3.5 w-3.5" />}
                            onClick={() => setDiscardTarget(rep)}
                          >
                            Discard
                          </Button>
                        </>
                      ) : needsAction ? (
                        <Link to={`/app/reports/${rep.id}/edit`}>
                          <Button
                            type="button"
                            size="sm"
                            variant="primary"
                            leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}
                          >
                            Update &amp; resubmit
                          </Button>
                        </Link>
                      ) : (
                        <Link to={`/app/reports/${rep.id}`}>
                          <Button type="button" size="sm" variant="secondary">
                            View report
                          </Button>
                        </Link>
                      )}

                      {canReview && !draft && !isOwn && (
                        <Link to={`/app/reports/review/${rep.id}`}>
                          <Button type="button" size="sm" variant="tertiary">
                            Review
                          </Button>
                        </Link>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-2 border-t border-[var(--color-border-subtle)] type-body-s text-[var(--color-text-muted)]">
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                      {rep.location?.label ?? 'Area masked'} (±{rep.publicPrecisionM} m public mask)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      Observed: {rep.observationDate ?? rep.observedAt.slice(0, 10)}
                    </span>
                    <span>
                      Evidence: {rep.evidence.length} file(s)
                      {rep.measurements && rep.measurements.length > 0
                        ? ` · ${rep.measurements.length} optional reading(s)`
                        : ''}
                    </span>
                    <span>Contributor: {rep.ownerDisplay}</span>
                  </div>

                  {normalizeReportStatus(rep.status) === 'ADDITIONAL_INFORMATION_REQUESTED' &&
                    rep.publicFeedback && (
                      <Alert
                        tone="warning"
                        title="Reviewer requested additional details"
                        message={rep.publicFeedback}
                      />
                    )}
                </article>
              );
            })}

            {/* Pagination */}
            {listing.totalPages > 1 && (
              <nav
                aria-label="Reports pagination"
                className="flex items-center justify-between gap-3 pt-2"
              >
                <p className="type-body-s text-[var(--color-text-muted)]">
                  Page {listing.page} of {listing.totalPages}
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={listing.page <= 1}
                    onClick={() => updateQuery({ page: listing.page - 1 })}
                  >
                    Previous
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={listing.page >= listing.totalPages}
                    onClick={() => updateQuery({ page: listing.page + 1 })}
                  >
                    Next
                  </Button>
                </div>
              </nav>
            )}
          </div>
        )}

        {/* Honest Integration Readiness Footer Panel */}
        <Panel title="Reporting Storage & Integration Status">
          <div className="space-y-4">
            <p className="type-body-s text-[var(--color-text-secondary)]">
              Transparent overview of which reporting services run locally in your browser versus external adapters awaiting configuration.
            </p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {integrationStatuses.map((item) => (
                <div
                  key={item.providerId}
                  className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/50 p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="type-label text-[var(--color-text-primary)]">{item.label}</p>
                    <Badge
                      text={item.mode}
                      tone={item.mode === 'UNCONFIGURED' ? 'neutral' : 'simulated'}
                      size="sm"
                    />
                  </div>
                  <p className="type-body-s text-[var(--color-text-muted)]">{item.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </Panel>
      </div>

      <ConfirmDialog
        isOpen={Boolean(discardTarget)}
        onClose={() => setDiscardTarget(null)}
        onConfirm={() => void handleConfirmDiscard()}
        title="Discard local draft?"
        consequence={
          discardTarget
            ? `Permanently remove draft "${discardTarget.title}" and its stored evidence blobs from this browser?`
            : ''
        }
        confirmLabel={discardBusy ? 'Discarding...' : 'Discard draft'}
        tone="danger"
      />
    </AppShell>
  );
};
