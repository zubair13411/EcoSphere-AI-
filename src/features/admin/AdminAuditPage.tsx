import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import { Alert, Badge, Button, EmptyState, Panel, SearchField } from '../../components/ui';
import { formatSafeUtcIso } from '../../components/ErrorBoundary';
import { apiRequest } from '../../services/apiClient';
import type { DeadLetterDto } from '../monitoring/monitoringTypes';

interface AuditEventRow {
  id: string;
  actorUid: string;
  actorDisplay: string;
  action: string;
  targetType: string;
  targetId: string;
  reason: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export const AdminAuditPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { isDemoMode, emailVerified } = useAuth();
  const [events, setEvents] = useState<AuditEventRow[]>([]);
  const [deadLetters, setDeadLetters] = useState<DeadLetterDto[]>([]);
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAudit = useCallback(async () => {
    if (isDemoMode || !emailVerified) {
      setIsLoading(false);
      setEvents([]);
      setDeadLetters([]);
      return;
    }

    setIsLoading(true);
    setError(null);
    const [audRes, dlqRes] = await Promise.all([
      apiRequest<{ events: AuditEventRow[] }>('/admin/audit?limit=150', { requireAuth: true }),
      apiRequest<{ deadLetters: DeadLetterDto[] }>('/monitoring/dead-letters', { requireAuth: true }),
    ]);

    if (!audRes.ok) {
      setError(audRes.error?.message || 'Unable to load server audit events.');
    } else {
      setEvents(audRes.data?.events ?? []);
    }
    if (dlqRes.ok) {
      setDeadLetters(dlqRes.data?.deadLetters ?? []);
    }
    setIsLoading(false);
  }, [emailVerified, isDemoMode]);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit]);

  const filteredEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return events;
    return events.filter((ev) =>
      `${ev.action} ${ev.actorDisplay} ${ev.targetType} ${ev.targetId} ${ev.reason}`
        .toLowerCase()
        .includes(q),
    );
  }, [events, search]);

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6">
        {(isDemoMode || !emailVerified) && (
          <Alert
            tone="info"
            title="Live server audit trail requires verified Firebase Administrator session"
            message="Sign in with an authenticated Administrator account to inspect chronological RBAC, calibration, evidence, and migration audit events."
          />
        )}

        <Panel
          eyebrow="Immutable Governance Trace"
          title={`System Audit Log (${filteredEvents.length})`}
          isLoading={isLoading}
          error={error ?? undefined}
          onRetry={() => void loadAudit()}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Badge text="Read-Only Chronological" tone="neutral" size="sm" icon={<ShieldAlert className="h-3 w-3" />} />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}
                onClick={() => void loadAudit()}
              >
                Refresh
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <SearchField
              label="Filter audit events"
              value={search}
              onChange={setSearch}
              placeholder="Search action, actor, target ID, or reason..."
            />

            {filteredEvents.length === 0 ? (
              <EmptyState
                title="No audit events matched"
                reason={
                  isDemoMode
                    ? 'Sign in as a verified Firebase Administrator to query backend audit records.'
                    : 'Administrative, verification, device registration, and calibration actions appear here.'
                }
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse type-body-s">
                  <thead>
                    <tr className="border-b border-[var(--color-border-strong)] text-[var(--color-text-muted)]">
                      <th className="py-2 pr-3 font-medium">Timestamp (UTC)</th>
                      <th className="py-2 pr-3 font-medium">Action</th>
                      <th className="py-2 pr-3 font-medium">Actor</th>
                      <th className="py-2 pr-3 font-medium">Target</th>
                      <th className="py-2 font-medium">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border-subtle)]">
                    {filteredEvents.map((ev) => (
                      <tr key={ev.id}>
                        <td className="py-2.5 pr-3 whitespace-nowrap text-[var(--color-text-muted)]">
                          {formatSafeUtcIso(ev.createdAt, 19)}
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge text={ev.action} tone="info" size="sm" />
                        </td>
                        <td className="py-2.5 pr-3 text-[var(--color-text-primary)]">{ev.actorDisplay}</td>
                        <td className="py-2.5 pr-3 type-mono-s text-[var(--color-text-secondary)]">
                          {ev.targetType}:{ev.targetId}
                        </td>
                        <td className="py-2.5 text-[var(--color-text-secondary)]">{ev.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Panel>

        <Panel
          eyebrow="Telemetry Validation Integrity"
          title={`Rejected Telemetry Dead-Letter Queue (${deadLetters.length})`}
        >
          {deadLetters.length === 0 ? (
            <EmptyState
              title="Dead-letter queue is empty"
              reason="Malformed, unauthenticated, or unit-mismatched telemetry payloads rejected by the ingestion engine are archived here."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse type-body-s">
                <thead>
                  <tr className="border-b border-[var(--color-border-strong)] text-[var(--color-text-muted)]">
                    <th className="py-2 pr-3 font-medium">Timestamp (UTC)</th>
                    <th className="py-2 pr-3 font-medium">Device / Measurement ID</th>
                    <th className="py-2 font-medium">Rejection Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border-subtle)]">
                  {deadLetters.map((dlq) => (
                    <tr key={dlq.id}>
                      <td className="py-2.5 pr-3 whitespace-nowrap text-[var(--color-text-muted)]">
                        {formatSafeUtcIso(dlq.createdAt, 19)}
                      </td>
                      <td className="py-2.5 pr-3 type-mono-s text-[var(--color-text-primary)]">
                        {dlq.deviceId || 'unknown'} / {dlq.measurementId || 'none'}
                      </td>
                      <td className="py-2.5 text-[var(--color-error)]">{dlq.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </AppShell>
  );
};
