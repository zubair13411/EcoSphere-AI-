import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, RefreshCw, ShieldAlert } from 'lucide-react';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import { Alert, Badge, Button, EmptyState, Panel } from '../../components/ui';
import { apiRequest } from '../../services/apiClient';
import type { EnvironmentalAlertDto, ExternalProviderResultDto } from '../monitoring/monitoringTypes';

interface AnomalySummaryDto {
  totalEvents?: number;
  openEvents?: number;
  highPriorityEvents?: number;
  totalRuns?: number;
}

interface AnomalyEventRow {
  id: string;
  deviceId: string;
  measurementType: string;
  anomalyType: string;
  eventStatus: string;
  reviewPriority: string;
  score?: number;
  summary?: string;
  explanation?: string;
  observedAt?: string;
  createdAt?: string;
}

export const RiskAnalyzerPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const [summary, setSummary] = useState<AnomalySummaryDto | null>(null);
  const [events, setEvents] = useState<AnomalyEventRow[]>([]);
  const [alerts, setAlerts] = useState<EnvironmentalAlertDto[]>([]);
  const [providers, setProviders] = useState<ExternalProviderResultDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRiskInputs = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const [sumRes, evRes, alRes, provRes] = await Promise.all([
      apiRequest<{ summary: AnomalySummaryDto }>('/monitoring/anomalies/summary'),
      apiRequest<{ events: AnomalyEventRow[] }>('/monitoring/anomalies/events?limit=25'),
      apiRequest<{ alerts: EnvironmentalAlertDto[] }>('/monitoring/alerts'),
      apiRequest<{ providers: ExternalProviderResultDto[] }>('/monitoring/providers'),
    ]);

    if (!sumRes.ok && !alRes.ok && !provRes.ok) {
      setError('Unable to reach backend risk & anomaly evidence endpoints.');
    }
    setSummary(sumRes.data?.summary ?? null);
    setEvents(evRes.data?.events ?? []);
    setAlerts(alRes.data?.alerts ?? []);
    setProviders(provRes.data?.providers ?? []);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void loadRiskInputs();
  }, [loadRiskInputs]);

  const activeAlerts = alerts.filter((a) => a.status !== 'RESOLVED');
  const liveProviderReadings = providers.reduce((acc, p) => acc + p.readings.filter((r) => r.value !== null).length, 0);
  const hasEvidence = events.length > 0 || activeAlerts.length > 0 || liveProviderReadings > 0;

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6 pb-12">
        <Panel
          eyebrow="Transparent Evidence-Based Risk Synthesis"
          title="Environmental Risk Analyzer"
          isLoading={isLoading}
          error={error ?? undefined}
          onRetry={() => void loadRiskInputs()}
          actions={
            <div className="flex flex-wrap gap-2">
              <Link to="/app/intelligence/anomalies">
                <Button type="button" variant="secondary" size="sm">
                  Anomaly Detection
                </Button>
              </Link>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}
                onClick={() => void loadRiskInputs()}
              >
                Refresh evidence
              </Button>
            </div>
          }
          footer="Risk summaries are deterministic syntheses of verified telemetry, anomaly events, and official external provider feeds. EcoSphere AI never fabricates risk scores when measurements are absent."
        >
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 type-body-s">
              <div className="p-3.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)]">
                <p className="type-eyebrow text-[var(--color-text-muted)]">Evidence Status</p>
                <div className="mt-1">
                  <Badge
                    text={hasEvidence ? 'PARTIAL_EVIDENCE' : 'INSUFFICIENT_DATA'}
                    tone={hasEvidence ? 'warning' : 'neutral'}
                    size="sm"
                  />
                </div>
              </div>
              <div className="p-3.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)]">
                <p className="type-eyebrow text-[var(--color-text-muted)]">Open Anomaly Events</p>
                <p className="mt-1 tabular-nums-lining font-semibold text-[var(--color-text-primary)]">
                  {summary?.openEvents ?? events.length}
                </p>
              </div>
              <div className="p-3.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)]">
                <p className="type-eyebrow text-[var(--color-text-muted)]">Active Threshold Alerts</p>
                <p className="mt-1 tabular-nums-lining font-semibold text-[var(--color-text-primary)]">
                  {activeAlerts.length}
                </p>
              </div>
              <div className="p-3.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)]">
                <p className="type-eyebrow text-[var(--color-text-muted)]">Live External Readings</p>
                <p className="mt-1 tabular-nums-lining font-semibold text-[var(--color-text-primary)]">
                  {liveProviderReadings}
                </p>
              </div>
            </div>

            {!hasEvidence ? (
              <EmptyState
                title="No verified telemetry or anomaly events recorded yet"
                reason="Ingest sensor readings, trigger an anomaly analysis run in Anomaly Detection, or wait for official external feeds before interpreting site risk."
              />
            ) : (
              <div className="space-y-4">
                {activeAlerts.length > 0 && (
                  <div className="space-y-2">
                    <h2 className="type-heading-s text-[var(--color-text-primary)] flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-[var(--color-warning)]" aria-hidden="true" />
                      Active Threshold &amp; Health Alerts ({activeAlerts.length})
                    </h2>
                    <div className="space-y-2">
                      {activeAlerts.slice(0, 10).map((alert) => (
                        <Link
                          key={alert.id}
                          to={`/app/intelligence/risk/${encodeURIComponent(alert.id)}`}
                          className="block p-3.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] hover:border-[var(--color-border-strong)] bg-[var(--color-bg-surface)]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="type-label text-[var(--color-text-primary)]">{alert.title}</span>
                            <div className="flex gap-1.5">
                              <Badge text={alert.severity} tone={alert.severity === 'HIGH' ? 'error' : 'warning'} size="sm" />
                              <Badge text={alert.status} tone="info" size="sm" />
                            </div>
                          </div>
                          <p className="type-body-s text-[var(--color-text-secondary)] mt-1">{alert.summary}</p>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}

                {events.length > 0 && (
                  <div className="space-y-2">
                    <h2 className="type-heading-s text-[var(--color-text-primary)] flex items-center gap-2">
                      <ShieldAlert className="h-4 w-4 text-[var(--color-action-primary)]" aria-hidden="true" />
                      Statistical Anomaly Candidates ({events.length})
                    </h2>
                    <div className="space-y-2">
                      {events.slice(0, 10).map((ev) => (
                        <Link
                          key={ev.id}
                          to={`/app/intelligence/risk/${encodeURIComponent(ev.id)}`}
                          className="block p-3.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] hover:border-[var(--color-border-strong)] bg-[var(--color-bg-surface)]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="type-label text-[var(--color-text-primary)]">
                              {ev.measurementType.toUpperCase()} · {ev.anomalyType}
                            </span>
                            <Badge text={ev.reviewPriority} tone={ev.reviewPriority === 'HIGH' ? 'error' : 'warning'} size="sm" />
                          </div>
                          <p className="type-body-s text-[var(--color-text-muted)] mt-1">
                            Device: {ev.deviceId} · Status: {ev.eventStatus}
                          </p>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </Panel>
      </div>
    </AppShell>
  );
};

export const RiskAnalysisDetailPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { analysisId = '' } = useParams();
  const [alertRec, setAlertRec] = useState<EnvironmentalAlertDto | null>(null);
  const [eventRec, setEventRec] = useState<AnomalyEventRow | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const decoded = decodeURIComponent(analysisId).trim();
    const [alRes, evRes] = await Promise.all([
      apiRequest<{ alerts: EnvironmentalAlertDto[] }>('/monitoring/alerts'),
      apiRequest<{ events: AnomalyEventRow[] }>('/monitoring/anomalies/events?limit=100'),
    ]);
    if (!alRes.ok && !evRes.ok) {
      setError('Unable to reach backend risk analysis records.');
    }
    setAlertRec((alRes.data?.alerts ?? []).find((a) => a.id === decoded) ?? null);
    setEventRec((evRes.data?.events ?? []).find((e) => e.id === decoded) ?? null);
    setIsLoading(false);
  }, [analysisId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6 pb-12">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link to="/app/intelligence/risk">
            <Button type="button" variant="tertiary" size="sm" leadingIcon={<ArrowLeft className="h-4 w-4" />}>
              Back to Risk Analyzer
            </Button>
          </Link>
          <Link to="/app/interventions/new">
            <Button type="button" variant="primary" size="sm">
              Create intervention
            </Button>
          </Link>
        </div>

        {error && <Alert tone="error" title="Load failed" message={error} />}

        <Panel
          eyebrow="Risk Analysis Evidence Record"
          title={alertRec?.title || (eventRec ? `${eventRec.measurementType.toUpperCase()} · ${eventRec.anomalyType}` : `Analysis ${analysisId}`)}
          isLoading={isLoading}
        >
          {!alertRec && !eventRec ? (
            <EmptyState
              title="No risk record matched this analysis ID"
              reason={`No stored alert or statistical anomaly event matched "${analysisId}".`}
            />
          ) : alertRec ? (
            <dl className="space-y-3 type-body-s">
              <div>
                <dt className="type-eyebrow text-[var(--color-text-muted)]">Severity &amp; Status</dt>
                <dd className="mt-1 flex gap-2">
                  <Badge text={alertRec.severity} tone={alertRec.severity === 'HIGH' ? 'error' : 'warning'} size="sm" />
                  <Badge text={alertRec.status} tone="info" size="sm" />
                </dd>
              </div>
              <div>
                <dt className="type-eyebrow text-[var(--color-text-muted)]">Summary</dt>
                <dd className="mt-1 text-[var(--color-text-primary)]">{alertRec.summary}</dd>
              </div>
              <div>
                <dt className="type-eyebrow text-[var(--color-text-muted)]">Device &amp; Reference</dt>
                <dd className="mt-1 text-[var(--color-text-secondary)]">
                  Device: {alertRec.deviceId} · Standard: {alertRec.standardReference}
                </dd>
              </div>
            </dl>
          ) : eventRec ? (
            <dl className="space-y-3 type-body-s">
              <div>
                <dt className="type-eyebrow text-[var(--color-text-muted)]">Anomaly Classification</dt>
                <dd className="mt-1 flex gap-2">
                  <Badge text={eventRec.anomalyType} tone="warning" size="sm" />
                  <Badge text={eventRec.eventStatus} tone="info" size="sm" />
                </dd>
              </div>
              <div>
                <dt className="type-eyebrow text-[var(--color-text-muted)]">Evidence Explanation</dt>
                <dd className="mt-1 text-[var(--color-text-primary)]">
                  {eventRec.explanation || eventRec.summary || 'Deterministic statistical anomaly event.'}
                </dd>
              </div>
              <div>
                <dt className="type-eyebrow text-[var(--color-text-muted)]">Device &amp; Parameter</dt>
                <dd className="mt-1 text-[var(--color-text-secondary)]">
                  {eventRec.deviceId} · {eventRec.measurementType.toUpperCase()}
                </dd>
              </div>
            </dl>
          ) : null}
        </Panel>
      </div>
    </AppShell>
  );
};
