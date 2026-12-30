import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppShell } from '../../components/layout/AppShell';
import { Panel, Badge, Button, TextArea, Alert } from '../../components/ui';
import { useAuth } from '../../app/authContext';
import { defaultVerificationService } from './verificationService';

export const VerificationDisputesPage: React.FC = () => {
  const navigate = useNavigate();
  const { roles, personaKey, profile } = useAuth();
  const [, setRevision] = useState(0);

  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [resolutionText, setResolutionText] = useState('');
  const [targetStatus, setTargetStatus] = useState<any>('VERIFIED');

  React.useEffect(() => {
    return defaultVerificationService.subscribe(() => setRevision((r) => r + 1));
  }, []);

  const disputes = defaultVerificationService.listAllDisputes();
  const isAdmin = roles.includes('admin') || roles.includes('reviewer');

  const handleResolve = async (reportId: string, disputeId: string) => {
    if (!resolutionText.trim()) return;
    await defaultVerificationService.resolveDispute(reportId, disputeId, personaKey, profile.displayName, resolutionText, targetStatus);
    setResolvingId(null);
    setResolutionText('');
  };

  const routeMeta = {
    id: 'app-verification-disputes',
    path: '/app/verification/disputes',
    title: 'Verification Disputes & Appeals',
    shell: 'app' as const,
    accessLabel: 'Reviewer, Administrator',
    purpose: 'Examine active appeals, conflict escalations, and recorded dispute resolutions.',
    primaryAction: 'Resolve dispute',
    breadcrumbs: [
      { label: 'Participate' },
      { label: 'Verification Queue', to: '/app/verification' },
      { label: 'Disputes' },
    ],
  };

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-[var(--color-text-primary)]">Disputes, Appeals & Escalations</h2>
            <p className="type-body-m text-[var(--color-text-secondary)]">
              Formal review appeals and conflict resolutions managed under auditable administrative policy.
            </p>
          </div>
          <Button variant="secondary" onClick={() => navigate('/app/verification')}>
            Back to Queue
          </Button>
        </div>

        <Panel title="Active & Historical Disputes" eyebrow="Appeals requiring independent reassessment">
          <div className="space-y-4">
            {disputes.length === 0 ? (
              <p className="type-body-m text-[var(--color-text-secondary)] py-8 text-center">No active disputes or appeals filed.</p>
            ) : (
              disputes.map((d) => (
                <div key={d.id} className="p-4 bg-[var(--color-surface-sunken)] rounded-xl space-y-3 border border-[var(--color-border)]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="type-mono-s text-[var(--color-text-muted)]">Report ID: {d.reportId}</span>
                      <h3 className="text-lg font-bold text-[var(--color-text-primary)]">Dispute submitted by {d.submittedByDisplay}</h3>
                    </div>
                    <Badge text={d.status} tone={d.status === 'OPEN' ? 'error' : 'success'} />
                  </div>
                  <p className="type-body-s text-[var(--color-text-secondary)]">{d.reason}</p>
                  <div className="flex items-center justify-between pt-2 border-t border-[var(--color-border)]">
                    <span className="type-mono-s text-[var(--color-text-muted)]">Filed: {new Date(d.createdAt).toLocaleString()}</span>
                    <div className="flex gap-2">
                      <Button variant="secondary" size="sm" onClick={() => navigate(`/app/verification/${d.reportId}`)}>
                        Examine Report
                      </Button>
                      {isAdmin && d.status === 'OPEN' && (
                        <Button variant="primary" size="sm" onClick={() => setResolvingId(d.id)}>
                          Resolve Dispute
                        </Button>
                      )}
                    </div>
                  </div>

                  {resolvingId === d.id && (
                    <div className="p-4 bg-[var(--color-surface)] rounded-lg space-y-3 border border-[var(--color-border)] mt-3">
                      <h4 className="type-label text-[var(--color-text-primary)]">Record Resolution</h4>
                      <TextArea
                        label="Resolution Rationale *"
                        rows={3}
                        value={resolutionText}
                        onChange={(e) => setResolutionText(e.target.value)}
                        placeholder="Explain resolution and outcome..."
                      />
                      <div>
                        <label className="type-label block text-[var(--color-text-primary)] mb-1">Target Report Status</label>
                        <select
                          className="w-full p-2.5 rounded-lg bg-[var(--color-surface-sunken)] border border-[var(--color-border)] text-[var(--color-text-primary)] type-body-m"
                          value={targetStatus}
                          onChange={(e) => setTargetStatus(e.target.value)}
                        >
                          <option value="VERIFIED">VERIFIED</option>
                          <option value="REJECTED">REJECTED</option>
                          <option value="ADDITIONAL_INFORMATION_REQUESTED">ADDITIONAL INFORMATION REQUESTED</option>
                        </select>
                      </div>
                      <div className="flex justify-end gap-2">
                        <Button variant="secondary" size="sm" onClick={() => setResolvingId(null)}>Cancel</Button>
                        <Button variant="primary" size="sm" onClick={() => handleResolve(d.reportId, d.id)}>Confirm Resolution</Button>
                      </div>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </Panel>
      </div>
    </AppShell>
  );
};
