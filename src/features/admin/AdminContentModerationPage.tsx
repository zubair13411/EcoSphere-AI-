import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, RefreshCw, XCircle } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import { Alert, Badge, Button, EmptyState, Panel, TextField, useToast } from '../../components/ui';
import { apiRequest } from '../../services/apiClient';

interface ResearchSubmissionRow {
  id: string;
  title: string;
  type: string;
  category?: string;
  status: string;
  submitterUid?: string;
  createdAt?: string;
  reviewerNotes?: string;
}

export const AdminContentModerationPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { isDemoMode, emailVerified } = useAuth();
  const { pushToast } = useToast();

  const [submissions, setSubmissions] = useState<ResearchSubmissionRow[]>([]);
  const [notes, setNotes] = useState('Reviewed source metadata and attribution.');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadSubmissions = useCallback(async () => {
    if (isDemoMode || !emailVerified) {
      setIsLoading(false);
      setSubmissions([]);
      return;
    }
    setIsLoading(true);
    setError(null);
    const res = await apiRequest<{ submissions: ResearchSubmissionRow[] }>(
      '/research/admin/submissions',
      { requireAuth: true },
    );
    if (!res.ok) {
      setError(res.error?.message || 'Unable to load research moderation queue.');
      setSubmissions([]);
    } else {
      setSubmissions(res.data?.submissions ?? []);
    }
    setIsLoading(false);
  }, [emailVerified, isDemoMode]);

  useEffect(() => {
    void loadSubmissions();
  }, [loadSubmissions]);

  const handleDecision = async (id: string, decision: 'PUBLISHED' | 'REJECTED') => {
    setBusyId(id);
    const res = await apiRequest<{ submission: ResearchSubmissionRow }>(
      `/research/admin/submissions/${id}/review`,
      {
        method: 'PATCH',
        requireAuth: true,
        body: { decision, reviewerNotes: notes.trim() },
      },
    );
    setBusyId(null);
    if (!res.ok) {
      pushToast({ tone: 'error', message: res.error?.message || 'Moderation action failed.' });
      return;
    }
    pushToast({ tone: 'success', message: `Submission marked ${decision}.` });
    void loadSubmissions();
  };

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6 pb-12">
        {(isDemoMode || !emailVerified) && (
          <Alert
            tone="info"
            title="Verified Administrator session required"
            message="Sign in with a verified Administrator account to review and publish submitted Research Hub items."
          />
        )}

        <Panel
          eyebrow="Content Governance"
          title={`Research Submission Moderation Queue (${submissions.length})`}
          isLoading={isLoading}
          error={error ?? undefined}
          onRetry={() => void loadSubmissions()}
          actions={
            <div className="flex flex-wrap gap-2">
              <Link to="/app/reports/review">
                <Button type="button" variant="secondary" size="sm">
                  Report Review Queue
                </Button>
              </Link>
              <Link to="/app/verification/queue">
                <Button type="button" variant="secondary" size="sm">
                  Verification Queue
                </Button>
              </Link>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}
                onClick={() => void loadSubmissions()}
              >
                Refresh
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <TextField
              label="Reviewer note recorded with moderation decisions"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />

            {submissions.length === 0 ? (
              <EmptyState
                title="No research submissions awaiting moderation"
                reason={
                  isDemoMode
                    ? 'Sign in with a verified Administrator account to query live submissions.'
                    : 'Submitted research articles, datasets, and projects appear here for publication review.'
                }
              />
            ) : (
              <div className="space-y-3">
                {submissions.map((sub) => (
                  <div
                    key={sub.id}
                    className="p-4 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          text={sub.status}
                          tone={
                            sub.status === 'PUBLISHED'
                              ? 'success'
                              : sub.status === 'REJECTED'
                                ? 'error'
                                : 'warning'
                          }
                          size="sm"
                        />
                        <Badge text={sub.type} tone="neutral" size="sm" />
                        {sub.category && <Badge text={sub.category} tone="info" size="sm" />}
                      </div>
                      <p className="type-label text-[var(--color-text-primary)]">{sub.title}</p>
                      <p className="type-mono-s text-[var(--color-text-muted)]">ID: {sub.id}</p>
                    </div>
                    {sub.status !== 'PUBLISHED' && sub.status !== 'REJECTED' && (
                      <div className="flex flex-wrap gap-2 shrink-0">
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          leadingIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                          isLoading={busyId === sub.id}
                          onClick={() => void handleDecision(sub.id, 'PUBLISHED')}
                        >
                          Publish
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          leadingIcon={<XCircle className="h-3.5 w-3.5" />}
                          isLoading={busyId === sub.id}
                          onClick={() => void handleDecision(sub.id, 'REJECTED')}
                        >
                          Reject
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </Panel>
      </div>
    </AppShell>
  );
};
