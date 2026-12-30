import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Download, RefreshCw } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import { Alert, Badge, Button, EmptyState, Panel } from '../../components/ui';
import { apiRequest } from '../../services/apiClient';

interface InterventionSummaryDto {
  id: string;
  title: string;
  description?: string;
  category?: string;
  status: string;
  locationLabel?: string;
  region?: string;
  leadDisplay?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface ImpactStatusDto {
  engine?: { available?: boolean; message?: string };
  dependencies?: {
    f05Measurements?: { total?: number; validated?: number };
    f11ComparisonEngine?: { groupsCount?: number; approvedDatasetsCount?: number };
  };
}

export const ImpactTrackerPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { isDemoMode, emailVerified } = useAuth();
  const [interventions, setInterventions] = useState<InterventionSummaryDto[]>([]);
  const [impactStatus, setImpactStatus] = useState<ImpactStatusDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadImpact = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const stRes = await apiRequest<ImpactStatusDto>('/impact/status');
    setImpactStatus(stRes.data ?? null);
    if (!isDemoMode && emailVerified) {
      const ivRes = await apiRequest<{ interventions: InterventionSummaryDto[] }>('/interventions', {
        requireAuth: true,
      });
      if (!ivRes.ok) {
        setError(ivRes.error?.message || 'Unable to load persisted interventions.');
      } else {
        setInterventions(ivRes.data?.interventions ?? []);
      }
    } else {
      setInterventions([]);
    }
    setIsLoading(false);
  }, [emailVerified, isDemoMode]);

  useEffect(() => {
    void loadImpact();
  }, [loadImpact]);

  const handleExportCsv = () => {
    const rows = [
      ['id', 'title', 'category', 'status', 'location', 'updated_at'],
      ...interventions.map((i) => [
        i.id,
        i.title,
        i.category ?? '',
        i.status,
        i.locationLabel ?? i.region ?? '',
        i.updatedAt ?? i.createdAt ?? '',
      ]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ecosphere-impact-records.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6 pb-12">
        <Panel
          eyebrow="Environmental Impact Engine"
          title="Environmental Impact Tracker"
          isLoading={isLoading}
          error={error ?? undefined}
          onRetry={() => void loadImpact()}
          actions={
            <div className="flex flex-wrap gap-2">
              <Link to="/app/impact/baci">
                <Button type="button" variant="secondary" size="sm">
                  BACI Framework
                </Button>
              </Link>
              <Link to="/app/impact/comparison">
                <Button type="button" variant="secondary" size="sm">
                  Comparison Engine
                </Button>
              </Link>
              {interventions.length > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  leadingIcon={<Download className="h-3.5 w-3.5" />}
                  onClick={handleExportCsv}
                >
                  Export CSV
                </Button>
              )}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}
                onClick={() => void loadImpact()}
              >
                Refresh
              </Button>
            </div>
          }
          footer="Measured, calculated, inferred, and unverified impact indicators remain strictly separated. Causal attribution requires validated Before–After–Control–Impact (BACI) datasets."
        >
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 type-body-s">
              <div className="p-3.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)]">
                <p className="type-eyebrow text-[var(--color-text-muted)]">Tracked Interventions</p>
                <p className="mt-1 tabular-nums-lining font-semibold text-[var(--color-text-primary)]">
                  {interventions.length}
                </p>
              </div>
              <div className="p-3.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)]">
                <p className="type-eyebrow text-[var(--color-text-muted)]">BACI Python Engine</p>
                <div className="mt-1">
                  <Badge
                    text={impactStatus?.engine?.available ? 'AVAILABLE' : 'STANDBY'}
                    tone={impactStatus?.engine?.available ? 'success' : 'neutral'}
                    size="sm"
                  />
                </div>
              </div>
              <div className="p-3.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)]">
                <p className="type-eyebrow text-[var(--color-text-muted)]">Validated Readings</p>
                <p className="mt-1 tabular-nums-lining font-semibold text-[var(--color-text-primary)]">
                  {impactStatus?.dependencies?.f05Measurements?.validated ?? 0}
                </p>
              </div>
              <div className="p-3.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)]">
                <p className="type-eyebrow text-[var(--color-text-muted)]">Approved Comparison Datasets</p>
                <p className="mt-1 tabular-nums-lining font-semibold text-[var(--color-text-primary)]">
                  {impactStatus?.dependencies?.f11ComparisonEngine?.approvedDatasetsCount ?? 0}
                </p>
              </div>
            </div>

            {interventions.length === 0 ? (
              <div className="space-y-3">
                <EmptyState
                  title="No environmental intervention impact records stored yet"
                  reason="Propose and track an intervention in the Intervention Tracker to compare baseline and post-intervention evidence."
                />
                <div className="flex justify-center">
                  <Link to="/app/interventions/new">
                    <Button variant="primary">New intervention</Button>
                  </Link>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                {interventions.map((iv) => (
                  <Link
                    key={iv.id}
                    to={`/app/impact/${encodeURIComponent(iv.id)}`}
                    className="block p-4 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] hover:border-[var(--color-border-strong)] bg-[var(--color-bg-surface)]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="type-label text-[var(--color-text-primary)]">{iv.title}</span>
                      <div className="flex gap-1.5">
                        {iv.category && <Badge text={iv.category} tone="info" size="sm" />}
                        <Badge text={iv.status} tone="neutral" size="sm" />
                      </div>
                    </div>
                    {iv.description && (
                      <p className="type-body-s text-[var(--color-text-secondary)] mt-1 line-clamp-2">{iv.description}</p>
                    )}
                  </Link>
                ))}
              </div>
            )}
          </div>
        </Panel>
      </div>
    </AppShell>
  );
};

export const ImpactRecordDetailPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { recordId = '' } = useParams();
  const [record, setRecord] = useState<InterventionSummaryDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRecord = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const res = await apiRequest<{ intervention?: InterventionSummaryDto }>(
      `/interventions/${encodeURIComponent(recordId)}`,
    );
    if (!res.ok) {
      setError(res.error?.message || 'Unable to load impact record.');
      setRecord(null);
    } else {
      setRecord(res.data?.intervention ?? null);
    }
    setIsLoading(false);
  }, [recordId]);

  useEffect(() => {
    void loadRecord();
  }, [loadRecord]);

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6 pb-12">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link to="/app/impact">
            <Button type="button" variant="tertiary" size="sm" leadingIcon={<ArrowLeft className="h-4 w-4" />}>
              Back to Impact Tracker
            </Button>
          </Link>
          {record && (
            <Link to={`/app/interventions/${encodeURIComponent(record.id)}`}>
              <Button type="button" variant="primary" size="sm">
                Open intervention
              </Button>
            </Link>
          )}
        </div>

        {error && <Alert tone="error" title="Record lookup failed" message={error} />}

        <Panel
          eyebrow="Impact Record Detail"
          title={record?.title || `Impact Record ${recordId}`}
          isLoading={isLoading}
        >
          {!record ? (
            <EmptyState
              title="No impact record found for this ID"
              reason={`No persisted intervention or impact record matched "${recordId}".`}
            />
          ) : (
            <dl className="space-y-3 type-body-s">
              <div>
                <dt className="type-eyebrow text-[var(--color-text-muted)]">Status &amp; Category</dt>
                <dd className="mt-1 flex gap-2">
                  <Badge text={record.status} tone="info" size="sm" />
                  {record.category && <Badge text={record.category} tone="neutral" size="sm" />}
                </dd>
              </div>
              {record.description && (
                <div>
                  <dt className="type-eyebrow text-[var(--color-text-muted)]">Description</dt>
                  <dd className="mt-1 text-[var(--color-text-primary)]">{record.description}</dd>
                </div>
              )}
              <div>
                <dt className="type-eyebrow text-[var(--color-text-muted)]">Location</dt>
                <dd className="mt-1 text-[var(--color-text-secondary)]">
                  {record.locationLabel || record.region || 'Not specified'}
                </dd>
              </div>
            </dl>
          )}
        </Panel>
      </div>
    </AppShell>
  );
};
