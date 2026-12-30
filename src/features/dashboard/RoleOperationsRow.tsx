import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckSquare, ClipboardList, Eye, Layers } from 'lucide-react';
import { ROLE_LABELS } from '../../app/roles';
import { DataProvenanceLabel } from '../../components/data';
import { Badge, Button, EmptyState, ErrorState, Panel, Skeleton } from '../../components/ui';
import { formatTimestampPair } from '../../data/provenance';
import type { OperationsPanelPayload, PanelAsyncState } from './dashboardService';

export interface RoleOperationsRowProps {
  state: PanelAsyncState<OperationsPanelPayload>;
  onRetry: () => void;
}

export const RoleOperationsRow: React.FC<RoleOperationsRowProps> = ({ state, onRetry }) => {
  const [obsLimit, setObsLimit] = useState(4);
  const [actLimit, setActLimit] = useState(5);

  if (state.status === 'loading') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5">
          <Skeleton shape="panel" label="Loading role task inbox" />
        </div>
        <div className="lg:col-span-7">
          <Skeleton shape="table" label="Loading recent observations and activity" />
        </div>
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <ErrorState
        variant="panel"
        kind="network"
        message={state.errorMessage ?? 'Unable to load workspace tasks and observations.'}
        onRetry={onRetry}
      />
    );
  }

  if (state.status === 'unavailable' || !state.data) {
    return (
      <EmptyState
        variant="panel"
        icon="not-connected"
        title="Operations feed unavailable"
        reason={state.unavailableReason ?? 'Tasks and activity records are unavailable.'}
        action={{ label: 'Retry', onClick: onRetry }}
      />
    );
  }

  const { observations, totalObservationsCount, activityFeed, totalActivityCount, roleSlices } =
    state.data;
  const visibleObservations = observations.slice(0, obsLimit);
  const visibleActivity = activityFeed.slice(0, actLimit);

  return (
    <div className="space-y-6">
      {/* Row A: Role-Specific Pending Tasks + Reviewer Queue Summary (if authorized) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Panel
          eyebrow="Task inbox"
          title="Role-Filtered Pending Tasks"
          className={roleSlices.reviewerQueue ? 'lg:col-span-7' : 'lg:col-span-12'}
          actions={<Badge text={`${roleSlices.tasks.length} items`} tone="neutral" size="sm" />}
        >
          {roleSlices.tasks.length === 0 ? (
            <EmptyState
              variant="panel"
              icon="contour"
              title="No pending tasks for your role"
              reason="All assigned checklists and active local actions are up to date."
            />
          ) : (
            <ul className="divide-y divide-[var(--color-border-subtle)] border border-[var(--color-border-subtle)] rounded-[var(--radius-s)]">
              {roleSlices.tasks.map((task) => (
                <li
                  key={task.id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[var(--color-bg-surface)]"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge text={ROLE_LABELS[task.roleOwner]} tone="neutral" size="sm" />
                      <Badge text={task.priorityLabel} tone={task.tone} size="sm" />
                    </div>
                    <p className="type-heading-s text-[var(--color-text-primary)]">{task.title}</p>
                    <p className="type-body-s text-[var(--color-text-secondary)]">{task.detail}</p>
                  </div>
                  <Link to={task.linkTo} className="shrink-0">
                    <Button
                      variant="secondary"
                      size="sm"
                      trailingIcon={<ArrowRight className="h-3.5 w-3.5" />}
                    >
                      {task.linkLabel}
                    </Button>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {/* Reviewer Queue Summary — ONLY rendered when authorized payload exists */}
        {roleSlices.reviewerQueue && (
          <Panel
            eyebrow="Verification workflow"
            title="Reviewer Queue Snapshot"
            variant="editorial"
            className="lg:col-span-5"
            actions={<Badge text={roleSlices.reviewerQueue.rubricVersion} tone="info" size="sm" />}
          >
            <div className="space-y-4">
              <dl className="grid grid-cols-2 gap-3">
                <div className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-3">
                  <dt className="type-eyebrow text-[var(--color-text-muted)]">Reports awaiting review</dt>
                  <dd className="type-metric-l tabular-nums-lining text-[var(--color-text-primary)] mt-1">
                    {roleSlices.reviewerQueue.pendingReportsCount}
                  </dd>
                </div>
                <div className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-3">
                  <dt className="type-eyebrow text-[var(--color-text-muted)]">Interventions unverified</dt>
                  <dd className="type-metric-l tabular-nums-lining text-[var(--color-text-primary)] mt-1">
                    {roleSlices.reviewerQueue.interventionsAwaitingVerification}
                  </dd>
                </div>
              </dl>

              <p className="type-body-s text-[var(--color-text-secondary)]">
                Oldest queued item:{' '}
                <strong className="type-mono-s text-[var(--color-text-primary)]">
                  {roleSlices.reviewerQueue.oldestWaitingUtc ?? 'Queue clear'}
                </strong>
              </p>

              <Link to="/app/verification/queue">
                <Button variant="primary" size="md" leadingIcon={<CheckSquare className="h-4 w-4" />}>
                  Open verification queue
                </Button>
              </Link>
            </div>
          </Panel>
        )}
      </div>

      {/* Row B: Recent Observations (bounded paginated) & Activity Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Panel
          eyebrow="Recent observations"
          title="Field Observations & Telemetry Notes"
          className="lg:col-span-6"
          actions={
            <Badge
              text={`${visibleObservations.length} of ${totalObservationsCount}`}
              tone="neutral"
              size="sm"
            />
          }
          footer={
            totalObservationsCount > obsLimit ? (
              <button
                type="button"
                onClick={() => setObsLimit((n) => n + 6)}
                className="type-label text-[var(--color-link)] hover:underline"
              >
                Show more observations
              </button>
            ) : undefined
          }
        >
          {visibleObservations.length === 0 ? (
            <EmptyState
              variant="panel"
              icon="contour"
              title="No observations in this area/window"
              reason="Widen your time filter or clear area filters to inspect recorded observations."
            />
          ) : (
            <ul className="divide-y divide-[var(--color-border-subtle)] border border-[var(--color-border-subtle)] rounded-[var(--radius-s)]">
              {visibleObservations.map((obs) => {
                const time = formatTimestampPair(obs.observedAt);
                const targetRoute = obs.reportId
                  ? `/app/reports/${obs.reportId}`
                  : `/app/monitoring/${obs.domain ?? 'water'}`;
                return (
                  <li key={obs.id} className="p-3.5 space-y-2 bg-[var(--color-bg-surface)]">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <span className="type-eyebrow text-[var(--color-text-accent)] inline-flex items-center gap-1">
                          <Eye className="h-3 w-3" aria-hidden="true" />
                          {obs.category} · {obs.location?.label ?? 'Area unspecified'}
                        </span>
                        <h3 className="type-heading-s text-[var(--color-text-primary)]">{obs.title}</h3>
                      </div>
                      <span className="type-mono-s text-[var(--color-text-muted)] shrink-0">
                        {time.utc}
                      </span>
                    </div>

                    <p className="type-body-s text-[var(--color-text-secondary)]">{obs.summary}</p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <DataProvenanceLabel
                        provenance={{
                          origin: obs.origin,
                          sourceName: obs.sourceName,
                          observedAt: obs.observedAt,
                          isDemo: obs.isDemo,
                          isSimulated: obs.isSimulated,
                          reviewState: obs.reviewState,
                          quality: obs.quality,
                        }}
                        size="sm"
                      />
                      <Link
                        to={targetRoute}
                        className="type-body-s font-medium text-[var(--color-link)] hover:underline"
                      >
                        Open record
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel
          eyebrow="Recent activity"
          title="Community & Verification Timeline"
          className="lg:col-span-6"
          actions={
            <Badge
              text={`${visibleActivity.length} of ${totalActivityCount}`}
              tone="neutral"
              size="sm"
            />
          }
          footer={
            totalActivityCount > actLimit ? (
              <button
                type="button"
                onClick={() => setActLimit((n) => n + 5)}
                className="type-label text-[var(--color-link)] hover:underline"
              >
                Load more activity
              </button>
            ) : undefined
          }
        >
          {visibleActivity.length === 0 ? (
            <EmptyState
              variant="panel"
              icon="contour"
              title="No recent activity matches active filters"
              reason="Adjust area or time range filters to view reports, verification decisions, and interventions."
            />
          ) : (
            <ul className="divide-y divide-[var(--color-border-subtle)] border border-[var(--color-border-subtle)] rounded-[var(--radius-s)]">
              {visibleActivity.map((item) => (
                <li
                  key={item.id}
                  className="p-3.5 flex items-start justify-between gap-3 bg-[var(--color-bg-surface)]"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge text={item.statusLabel} tone={item.tone} size="sm" />
                      <span className="type-mono-s text-[var(--color-text-muted)]">
                        {item.timestampUtc}
                      </span>
                    </div>
                    <p className="type-heading-s text-[var(--color-text-primary)]">{item.title}</p>
                    <p className="type-body-s text-[var(--color-text-secondary)]">{item.detail}</p>
                  </div>
                  <Link
                    to={item.linkTo}
                    className="shrink-0 inline-flex items-center gap-1 type-body-s font-medium text-[var(--color-link)] hover:underline"
                    aria-label={`Open ${item.title}`}
                  >
                    {item.kind === 'intervention' ? (
                      <Layers className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <ClipboardList className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>View</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
};
