import React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Bell, Check, Plug, ShieldAlert, Wrench } from 'lucide-react';
import { StationStatusBadge, VerificationBadge } from '../../components/data';
import { Badge, Button, EmptyState, ErrorState, Panel, ProgressBar, Skeleton } from '../../components/ui';
import { formatTimestampPair } from '../../data/provenance';
import type { Quality } from '../../data/types';
import type { AdminDiagnosticsSlice } from './dashboardLogic';
import type { CoverageQualityPanelPayload, PanelAsyncState } from './dashboardService';

export interface CoverageQualityRowProps {
  state: PanelAsyncState<CoverageQualityPanelPayload>;
  emphasizeDataQuality: boolean;
  adminDiagnostics: AdminDiagnosticsSlice | null;
  onMarkNotificationRead: (id: string) => void;
  onMarkAllNotificationsRead: () => void;
  onRetry: () => void;
}

const QUALITY_ORDER: Quality[] = ['GOOD', 'SUSPECT', 'POOR', 'MISSING', 'NOT_ASSESSED'];

export const CoverageQualityRow: React.FC<CoverageQualityRowProps> = ({
  state,
  emphasizeDataQuality,
  adminDiagnostics,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onRetry,
}) => {
  if (state.status === 'loading') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6">
          <Skeleton shape="panel" label="Loading station coverage" />
        </div>
        <div className="lg:col-span-6">
          <Skeleton shape="panel" label="Loading data quality and notifications" />
        </div>
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <ErrorState
        variant="panel"
        kind="network"
        message={state.errorMessage ?? 'Unable to load station coverage and data quality metrics.'}
        onRetry={onRetry}
      />
    );
  }

  if (state.status === 'unavailable' || !state.data) {
    return (
      <EmptyState
        variant="panel"
        icon="not-connected"
        title="Coverage and quality telemetry unavailable"
        reason={state.unavailableReason ?? 'Station and quality repository unavailable.'}
        action={{ label: 'Retry', onClick: onRetry }}
      />
    );
  }

  const { coverage, dataQuality, interventions, notifications } = state.data;
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <div className="space-y-6">
      {/* Row 1: Coverage & Data Quality */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Panel
          eyebrow="Monitoring coverage"
          title="Stations by Environmental Domain"
          className={emphasizeDataQuality ? 'lg:col-span-6 lg:order-2' : 'lg:col-span-6'}
          footer={
            <span>
              Simulated stations always appear as Simulated and never as Online telemetry nodes.
            </span>
          }
        >
          <div className="space-y-4">
            {coverage.map((domain) => (
              <div
                key={domain.domain}
                className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="type-heading-s text-[var(--color-text-primary)]">
                    {domain.label}
                  </h3>
                  {domain.status === 'unavailable' ? (
                    <Badge text="UNAVAILABLE" tone="risk-unknown" size="sm" />
                  ) : (
                    <Badge text={`${domain.stations.length} station(s)`} tone="neutral" size="sm" />
                  )}
                </div>

                {domain.status === 'unavailable' ? (
                  <p className="type-body-s text-[var(--color-text-muted)]">
                    {domain.unavailableReason}
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {domain.stations.map((st) => (
                      <li
                        key={st.id}
                        className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t first:border-t-0 first:pt-0 border-[var(--color-border-subtle)]"
                      >
                        <div className="min-w-0">
                          <Link
                            to={st.linkedRoute}
                            className="type-label text-[var(--color-link)] hover:underline"
                          >
                            {st.name}
                          </Link>
                          <p className="type-mono-s text-[var(--color-text-muted)]">
                            {st.areaLabel} · Last seen {st.lastSeenUtc}
                          </p>
                        </div>
                        <StationStatusBadge
                          status={st.status}
                          mode={st.mode}
                          lastSeenAt={st.lastSeenUtc}
                          size="sm"
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </Panel>

        <Panel
          eyebrow="Data quality"
          title="Quality Breakdown & Reliability Warnings"
          variant={emphasizeDataQuality ? 'editorial' : 'default'}
          className={emphasizeDataQuality ? 'lg:col-span-6 lg:order-1' : 'lg:col-span-6'}
          actions={
            dataQuality.hasQualityWarnings ? (
              <Badge
                text="Warnings present"
                tone="warning"
                size="sm"
                icon={<AlertTriangle className="h-3 w-3" />}
              />
            ) : (
              <Badge text="All checks clear" tone="success" size="sm" />
            )
          }
        >
          <div className="space-y-4">
            <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {QUALITY_ORDER.map((q) => (
                <div
                  key={q}
                  className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-3"
                >
                  <dt className="type-eyebrow text-[var(--color-text-muted)]">
                    {q.replace(/_/g, ' ')}
                  </dt>
                  <dd className="type-metric-m tabular-nums-lining text-[var(--color-text-primary)] mt-0.5">
                    {dataQuality.countsByQuality[q]}
                  </dd>
                </div>
              ))}
              <div className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-3">
                <dt className="type-eyebrow text-[var(--color-text-muted)]">Evaluated total</dt>
                <dd className="type-metric-m tabular-nums-lining text-[var(--color-text-primary)] mt-0.5">
                  {dataQuality.totalEvaluatedRecords}
                </dd>
              </div>
            </dl>

            <div className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/55 p-3.5 space-y-1.5 type-body-s">
              <div className="flex justify-between gap-2">
                <span className="text-[var(--color-text-secondary)]">
                  Offline / delayed stations
                </span>
                <span className="type-mono-s tabular-nums-lining font-semibold text-[var(--color-text-primary)]">
                  {dataQuality.offlineOrDelayedStationsCount}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--color-text-secondary)]">
                  Missing values or incomplete reports
                </span>
                <span className="type-mono-s tabular-nums-lining font-semibold text-[var(--color-text-primary)]">
                  {dataQuality.incompleteOrMissingCount}
                </span>
              </div>
              {dataQuality.suspectOrPoorIds.length > 0 && (
                <p className="text-[var(--color-text-muted)] pt-1 border-t border-[var(--color-border-subtle)]">
                  Flagged records requiring review: {dataQuality.suspectOrPoorIds.join(', ')}
                </p>
              )}
            </div>
          </div>
        </Panel>
      </div>

      {/* Row 2: Active Interventions & Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Panel
          eyebrow="Interventions"
          title="Active Community Interventions"
          className="lg:col-span-6"
          actions={
            <Link to="/app/interventions" className="type-label text-[var(--color-link)] hover:underline">
              All interventions
            </Link>
          }
        >
          {interventions.length === 0 ? (
            <EmptyState
              variant="panel"
              icon="contour"
              title="No active interventions in this filter"
              reason="Adjust area or category filters to view community intervention milestones."
            />
          ) : (
            <div className="space-y-4">
              {interventions.map((intv) => {
                const completedCount = intv.milestones.filter((m) => m.completed).length;
                const totalCount = intv.milestones.length;
                const pct = totalCount === 0 ? 0 : Math.round((completedCount / totalCount) * 100);
                return (
                  <article
                    key={intv.id}
                    className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <span className="type-eyebrow text-[var(--color-text-accent)]">
                          {intv.category} · {intv.location?.label ?? 'Area unspecified'}
                        </span>
                        <h3 className="type-heading-s text-[var(--color-text-primary)]">
                          <Link to={`/app/interventions/${intv.id}`} className="hover:underline">
                            {intv.title}
                          </Link>
                        </h3>
                      </div>
                      {/* §12.16: Stage and VerificationState displayed as distinct badges */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge text={`Stage: ${intv.stage.replace(/_/g, ' ')}`} tone="info" size="sm" />
                        <VerificationBadge reviewState={intv.verificationState} size="sm" />
                      </div>
                    </div>

                    <p className="type-body-s text-[var(--color-text-secondary)]">{intv.action}</p>

                    <ProgressBar
                      label={`${completedCount} of ${totalCount} milestones completed`}
                      value={pct}
                    />
                  </article>
                );
              })}
            </div>
          )}
        </Panel>

        <Panel
          eyebrow="Notifications"
          title="Workspace Alerts & Updates"
          className="lg:col-span-6"
          actions={
            <div className="flex items-center gap-2">
              <Badge
                text={`${unreadCount} unread`}
                tone={unreadCount > 0 ? 'info' : 'neutral'}
                size="sm"
                icon={<Bell className="h-3 w-3" />}
              />
              {unreadCount > 0 && (
                <Button variant="tertiary" size="sm" onClick={onMarkAllNotificationsRead}>
                  Mark all read
                </Button>
              )}
            </div>
          }
          footer={
            <span>
              Notification read state persists locally in this browser. Manage channels in{' '}
              <Link to="/app/settings/notifications" className="text-[var(--color-link)] hover:underline">
                Notification settings
              </Link>
              .
            </span>
          }
        >
          {notifications.length === 0 ? (
            <EmptyState
              variant="panel"
              icon="contour"
              title="No workspace notifications"
              reason="Calm defaults keep only essential updates here."
            />
          ) : (
            <ul className="divide-y divide-[var(--color-border-subtle)] border border-[var(--color-border-subtle)] rounded-[var(--radius-s)]">
              {notifications.map((notif) => (
                <li
                  key={notif.id}
                  className={`p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    notif.isRead
                      ? 'bg-[var(--color-bg-surface)] opacity-75'
                      : 'bg-[var(--color-bg-selected)]/35'
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        text={notif.isRead ? 'Read' : 'Unread'}
                        tone={notif.isRead ? 'neutral' : 'info'}
                        size="sm"
                      />
                      <span className="type-mono-s text-[var(--color-text-muted)]">
                        {formatTimestampPair(notif.createdAt).utc}
                      </span>
                    </div>
                    <Link
                      to={notif.link}
                      className="block type-label text-[var(--color-text-primary)] hover:text-[var(--color-link)] hover:underline"
                    >
                      {notif.title}
                    </Link>
                    <p className="type-body-s text-[var(--color-text-secondary)]">{notif.summary}</p>
                  </div>

                  {!notif.isRead && (
                    <Button
                      variant="secondary"
                      size="sm"
                      leadingIcon={<Check className="h-3.5 w-3.5" />}
                      onClick={() => onMarkNotificationRead(notif.id)}
                      className="shrink-0"
                    >
                      Mark read
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {/* Admin-Only System Integrations & Offline Device Diagnostics */}
      {adminDiagnostics && (
        <Panel
          eyebrow="Administrator governance"
          title="System Integrations & Device Telemetry Health"
          variant="editorial"
          actions={
            <Badge
              text={`${adminDiagnostics.offlineOrAlertStationsCount} station alerts · ${adminDiagnostics.rejectedTelemetryPacketsCount} rejected packets`}
              tone={adminDiagnostics.offlineOrAlertStationsCount > 0 ? 'error' : 'success'}
              size="sm"
              icon={<ShieldAlert className="h-3 w-3" />}
            />
          }
          footer={
            <span>
              Sensitive governance and gateway status are served strictly to authenticated administrators.
            </span>
          }
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 space-y-2.5">
              <h3 className="type-eyebrow text-[var(--color-text-accent)] inline-flex items-center gap-1.5">
                <Plug className="h-3.5 w-3.5" aria-hidden="true" />
                Provider & Integration Readiness
              </h3>
              <ul className="divide-y divide-[var(--color-border-subtle)] border border-[var(--color-border-subtle)] rounded-[var(--radius-s)] bg-[var(--color-bg-surface)]">
                {adminDiagnostics.integrations.map((item) => (
                  <li key={item.id} className="p-3 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="type-label text-[var(--color-text-primary)]">{item.label}</span>
                      <Badge
                        text={item.statusLabel}
                        tone={
                          item.mode === 'REAL'
                            ? 'success'
                            : item.mode === 'DEMO'
                              ? 'simulated'
                              : 'risk-unknown'
                        }
                        size="sm"
                      />
                    </div>
                    <p className="type-body-s text-[var(--color-text-secondary)]">{item.detail}</p>
                    {item.requiredConfig && item.mode === 'UNAVAILABLE' && (
                      <p className="type-mono-s text-[var(--color-text-muted)]">
                        Requires: {item.requiredConfig.join(', ')}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>

            <div className="lg:col-span-5 space-y-2.5">
              <h3 className="type-eyebrow text-[var(--color-text-accent)] inline-flex items-center gap-1.5">
                <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                Flagged Devices & Access Notes
              </h3>
              <div className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-3.5 space-y-3">
                {adminDiagnostics.flaggedDevices.length === 0 ? (
                  <p className="type-body-s text-[var(--color-text-muted)]">
                    No offline or packet-rejecting devices reported.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {adminDiagnostics.flaggedDevices.map((dev) => (
                      <li
                        key={dev.id}
                        className="flex items-center justify-between gap-2 type-body-s pb-2 last:pb-0 border-b last:border-b-0 border-[var(--color-border-subtle)]"
                      >
                        <div>
                          <span className="font-medium text-[var(--color-text-primary)]">
                            {dev.name}
                          </span>
                          <span className="block type-mono-s text-[var(--color-text-muted)]">
                            {dev.rejectedCount} rejected packet(s)
                          </span>
                        </div>
                        <Badge
                          text={dev.status}
                          tone={dev.status === 'OFFLINE' ? 'error' : 'warning'}
                          size="sm"
                        />
                      </li>
                    ))}
                  </ul>
                )}

                <div className="pt-2 border-t border-[var(--color-border-subtle)] flex items-center justify-between gap-2 type-body-s">
                  <span className="text-[var(--color-text-secondary)]">
                    Local role access notes
                  </span>
                  <span className="type-mono-s tabular-nums-lining font-semibold text-[var(--color-text-primary)]">
                    {adminDiagnostics.localRoleAccessRequestsCount}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </Panel>
      )}
    </div>
  );
};
