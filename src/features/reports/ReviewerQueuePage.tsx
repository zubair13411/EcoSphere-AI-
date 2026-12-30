import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ClipboardCheck, Clock, MapPin } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Panel,
} from '../../components/ui';
import type { CommunityReportRecord } from '../../data/types';
import { getReportCategoryMeta } from './reportCatalog';
import {
  type ReportViewerContext,
  normalizeReportStatus,
} from './reportLifecycle';
import { ReportStatusBadge } from './ReportStatusBadge';
import { defaultReportService } from './reportService';

type QueueFilter = 'pending_triage' | 'under_review' | 'needs_info' | 'resolved' | 'all';

export const ReviewerQueuePage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { isAuthenticated, personaKey, roles, profile } = useAuth();
  const [filter, setFilter] = useState<QueueFilter>('pending_triage');
  const [revision, setRevision] = useState(0);

  const viewer: ReportViewerContext = useMemo(
    () => ({
      isAuthenticated,
      personaKey,
      roles,
      displayName: profile.displayName,
    }),
    [isAuthenticated, personaKey, roles, profile.displayName],
  );

  useEffect(() => {
    const unsub = defaultReportService.subscribe(() => setRevision((r) => r + 1));
    return unsub;
  }, []);

  const queueResult = useMemo(() => {
    return defaultReportService.listReviewerQueueReports(viewer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer, revision]);

  if (!queueResult.ok) {
    return (
      <AppShell routeMeta={routeMeta}>
        <ErrorState kind="permission" message={queueResult.error.message} />
      </AppShell>
    );
  }

  const allReports = queueResult.data;

  const counts = {
    pending_triage: allReports.filter((r) => {
      const n = normalizeReportStatus(r.status);
      return n === 'SUBMITTED' || n === 'RESUBMITTED';
    }).length,
    under_review: allReports.filter((r) => normalizeReportStatus(r.status) === 'UNDER_REVIEW').length,
    needs_info: allReports.filter(
      (r) => normalizeReportStatus(r.status) === 'ADDITIONAL_INFORMATION_REQUESTED',
    ).length,
    resolved: allReports.filter((r) => {
      const n = normalizeReportStatus(r.status);
      return n === 'VERIFIED' || n === 'REJECTED' || n === 'DUPLICATE' || n === 'WITHDRAWN';
    }).length,
    all: allReports.length,
  };

  const visibleReports: CommunityReportRecord[] = allReports.filter((r) => {
    const n = normalizeReportStatus(r.status);
    if (filter === 'pending_triage') return n === 'SUBMITTED' || n === 'RESUBMITTED';
    if (filter === 'under_review') return n === 'UNDER_REVIEW';
    if (filter === 'needs_info') return n === 'ADDITIONAL_INFORMATION_REQUESTED';
    if (filter === 'resolved') {
      return n === 'VERIFIED' || n === 'REJECTED' || n === 'DUPLICATE' || n === 'WITHDRAWN';
    }
    return true;
  });

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link to="/app/reports">
            <Button type="button" variant="secondary" size="sm" leadingIcon={<ArrowLeft className="h-4 w-4" />}>
              Community reports explorer
            </Button>
          </Link>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant={filter === 'pending_triage' ? 'primary' : 'secondary'}
            onClick={() => setFilter('pending_triage')}
          >
            Pending triage ({counts.pending_triage})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={filter === 'under_review' ? 'primary' : 'secondary'}
            onClick={() => setFilter('under_review')}
          >
            Under review ({counts.under_review})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={filter === 'needs_info' ? 'primary' : 'secondary'}
            onClick={() => setFilter('needs_info')}
          >
            Needs contributor info ({counts.needs_info})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={filter === 'resolved' ? 'primary' : 'secondary'}
            onClick={() => setFilter('resolved')}
          >
            Resolved ({counts.resolved})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={filter === 'all' ? 'primary' : 'secondary'}
            onClick={() => setFilter('all')}
          >
            All ({counts.all})
          </Button>
        </div>

        {visibleReports.length === 0 ? (
          <Panel title="Queue filter result">
            <EmptyState
              title="No reports in this queue slice"
              reason="Switch tabs to inspect other review lifecycle states or return to the community explorer."
              action={
                filter !== 'all'
                  ? {
                      label: 'Show all queue items',
                      onClick: () => setFilter('all'),
                    }
                  : undefined
              }
            />
          </Panel>
        ) : (
          <div className="space-y-3">
            {visibleReports.map((rep) => {
              const cat = getReportCategoryMeta(rep.category);
              const isOwn = rep.ownerPersonaKey === personaKey;
              return (
                <article
                  key={rep.id}
                  className="rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <ReportStatusBadge status={rep.status} />
                      <Badge text={cat.label} tone="neutral" size="sm" />
                      {rep.potentialDuplicates && rep.potentialDuplicates.length > 0 && (
                        <Badge
                          text={`${rep.potentialDuplicates.length} duplicate suggestion(s)`}
                          tone="warning"
                          size="sm"
                        />
                      )}
                      {isOwn && <Badge text="Own submission (self-review blocked)" tone="warning" size="sm" />}
                    </div>

                    <h2 className="type-heading-s text-[var(--color-text-primary)]">{rep.title}</h2>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 type-body-s text-[var(--color-text-muted)]">
                      <span>Contributor: {rep.ownerDisplay}</span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                        {rep.location?.label ?? 'Area masked'}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        {rep.observationDate ?? rep.observedAt.slice(0, 10)}
                      </span>
                      <span>Evidence: {rep.evidence.length}</span>
                    </div>
                  </div>

                  <Link to={`/app/reports/review/${rep.id}`}>
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      leadingIcon={<ClipboardCheck className="h-4 w-4" />}
                    >
                      Inspect &amp; review
                    </Button>
                  </Link>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
};
