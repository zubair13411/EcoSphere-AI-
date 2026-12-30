import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppShell } from '../../components/layout/AppShell';
import { Panel, Badge, Button, TextField } from '../../components/ui';
import { useAuth } from '../../app/authContext';
import { defaultVerificationService } from './verificationService';

export const VerificationQueuePage: React.FC = () => {
  const navigate = useNavigate();
  const [revision, setRevision] = useState(0);
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [search, setSearch] = useState<string>('');

  React.useEffect(() => {
    return defaultVerificationService.subscribe(() => setRevision((r) => r + 1));
  }, []);

  const cases = useMemo(() => defaultVerificationService.listCases(), [revision]);

  const filteredCases = useMemo(() => {
    return cases.filter((c) => {
      if (filterStatus !== 'all' && c.status !== filterStatus) return false;
      if (search.trim() && !c.title.toLowerCase().includes(search.toLowerCase()) && !c.reportId.includes(search)) return false;
      return true;
    });
  }, [cases, filterStatus, search]);

  const routeMeta = {
    id: 'app-verification-queue',
    path: '/app/verification',
    title: 'Verification Queue',
    shell: 'app' as const,
    accessLabel: 'Reviewer, Administrator',
    purpose: 'Triage verification cases, inspect evidence assessments, and record independent consensus decisions.',
    primaryAction: 'Inspect case',
    breadcrumbs: [{ label: 'Participate' }, { label: 'Verification Queue' }],
  };

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-[var(--color-text-primary)]">Community Verification & Trust Engine</h2>
            <p className="type-body-m text-[var(--color-text-secondary)]">
              Authorized independent reviewer queue with strict separation of duties and cryptographic evidence validation.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="md" onClick={() => navigate('/app/verification/disputes')}>
              View Disputes & Appeals
            </Button>
          </div>
        </div>

        <Panel title="Verification Workload" eyebrow="Filter active cases by status and priority">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {['all', 'QUEUED', 'UNDER_REVIEW', 'DISPUTED', 'RESOLVED'].map((st) => (
                  <Button
                    key={st}
                    variant={filterStatus === st ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setFilterStatus(st)}
                  >
                    {st.replace(/_/g, ' ')}
                  </Button>
                ))}
              </div>
              <div className="w-full sm:w-64">
                <TextField
                  label=""
                  placeholder="Search cases..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--color-border)] type-label text-[var(--color-text-muted)]">
                    <th className="py-3 px-4">Report Title / ID</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Priority</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">TrustScore</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {filteredCases.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center type-body-m text-[var(--color-text-secondary)]">
                        No verification cases match current filters.
                      </td>
                    </tr>
                  ) : (
                    filteredCases.map((c) => {
                      const ts = defaultVerificationService.getTrustScore(c.reportId);
                      return (
                        <tr key={c.id} className="hover:bg-[var(--color-surface-sunken)]">
                          <td className="py-3 px-4">
                            <div className="font-semibold text-[var(--color-text-primary)]">{c.title}</div>
                            <div className="type-mono-s text-[var(--color-text-muted)]">{c.reportId}</div>
                          </td>
                          <td className="py-3 px-4 capitalize text-[var(--color-text-secondary)]">{c.category}</td>
                          <td className="py-3 px-4">
                            <Badge text={c.priority} tone={c.priority === 'HIGH' || c.priority === 'URGENT' ? 'error' : 'info'} size="sm" />
                          </td>
                          <td className="py-3 px-4">
                            <Badge text={c.status.replace(/_/g, ' ')} tone={c.status === 'RESOLVED' ? 'success' : c.status === 'DISPUTED' ? 'error' : 'warning'} size="sm" />
                          </td>
                          <td className="py-3 px-4 type-mono-s font-semibold">
                            {ts?.score !== null && ts?.score !== undefined ? `${ts.score}/100` : 'Unscored'}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <Button variant="secondary" size="sm" onClick={() => navigate(`/app/verification/${c.reportId}`)}>
                              Examine Case
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </Panel>
      </div>
    </AppShell>
  );
};
