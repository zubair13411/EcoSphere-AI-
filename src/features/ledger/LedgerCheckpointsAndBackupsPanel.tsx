import React, { useState } from 'react';
import { HardDrive, KeyRound, RefreshCw, ShieldCheck } from 'lucide-react';
import { Alert, Badge, Button, Dialog, Panel, useToast } from '../../components/ui';
import type {
  CheckpointRecord,
  LedgerBackupRecord,
  LedgerSecurityEventRecord,
  OutboxRecord,
} from '../../server/ledger/ledgerTypes';
import {
  createLedgerBackup,
  createLedgerCheckpoint,
  retryLedgerOutbox,
  truncateHash,
  verifyLedgerBackup,
  verifyLedgerCheckpoint,
} from './ledgerService';

export interface LedgerCheckpointsAndBackupsPanelProps {
  isVerifiedCloud: boolean;
  canCreateCheckpoint: boolean;
  isAdmin: boolean;
  signingConfigured: boolean;
  signingAlgorithm: string | null;
  publicKeyFingerprint: string | null;
  checkpoints: CheckpointRecord[];
  backups: LedgerBackupRecord[];
  outboxItems: OutboxRecord[];
  securityEvents: LedgerSecurityEventRecord[];
  onRefresh: () => void;
}

export const LedgerCheckpointsAndBackupsPanel: React.FC<LedgerCheckpointsAndBackupsPanelProps> = ({
  isVerifiedCloud,
  canCreateCheckpoint,
  isAdmin,
  signingConfigured,
  signingAlgorithm,
  publicKeyFingerprint,
  checkpoints,
  backups,
  outboxItems,
  securityEvents,
  onRefresh,
}) => {
  const { pushToast } = useToast();
  const [confirmCpOpen, setConfirmCpOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cpVerifyMessage, setCpVerifyMessage] = useState<string | null>(null);

  const handleCreateCheckpoint = async () => {
    setBusy(true);
    try {
      const res = await createLedgerCheckpoint();
      if (!res.ok || !res.data) {
        pushToast({ tone: 'error', message: res.error?.message || 'Failed to create checkpoint.' });
        return;
      }
      pushToast({
        tone: res.data.checkpoint.signatureStatus === 'SIGNED' ? 'success' : 'warning',
        message: `Checkpoint ${res.data.checkpoint.id} created (${res.data.checkpoint.signatureStatus}).`,
      });
      setConfirmCpOpen(false);
      onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyCheckpoint = async (id: string) => {
    setBusy(true);
    try {
      const res = await verifyLedgerCheckpoint(id);
      if (!res.ok || !res.data) {
        pushToast({ tone: 'error', message: res.error?.message || 'Checkpoint verification failed.' });
        return;
      }
      const msg = `${id}: overall=${res.data.overallStatus} | signature=${res.data.signature.status} (${res.data.signature.message})`;
      setCpVerifyMessage(msg);
      pushToast({
        tone: res.data.overallStatus === 'VERIFIED' ? 'success' : 'warning',
        message: `Checkpoint ${id}: ${res.data.overallStatus}`,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateBackup = async () => {
    setBusy(true);
    try {
      const res = await createLedgerBackup();
      if (!res.ok || !res.data) {
        pushToast({ tone: 'error', message: res.error?.message || 'Backup failed.' });
        return;
      }
      pushToast({ tone: 'success', message: `Hot SQLite backup ${res.data.backup.id} created and verified.` });
      onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyBackup = async (id: string) => {
    setBusy(true);
    try {
      const res = await verifyLedgerBackup(id);
      if (!res.ok || !res.data) {
        pushToast({ tone: 'error', message: res.error?.message || 'Backup verification failed.' });
        return;
      }
      const ok = res.data.sha256Matches && res.data.sqliteIntegrityOk;
      pushToast({
        tone: ok ? 'success' : 'error',
        message: ok
          ? `Backup ${id}: SHA-256 & SQLite integrity OK.`
          : `Backup ${id}: integrity verification detected a mismatch!`,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRetryOutbox = async () => {
    setBusy(true);
    try {
      const res = await retryLedgerOutbox();
      if (!res.ok || !res.data) {
        pushToast({ tone: 'error', message: res.error?.message || 'Outbox retry failed.' });
        return;
      }
      pushToast({
        tone: res.data.failed > 0 ? 'warning' : 'success',
        message: `Outbox processed ${res.data.processed}: ${res.data.committed} committed, ${res.data.failed} failed.`,
      });
      onRefresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <Alert
        tone={signingConfigured ? 'success' : 'warning'}
        title={signingConfigured ? `Checkpoint Signing Configured (${signingAlgorithm || 'Ed25519'})` : 'Checkpoints Currently Unsigned'}
        message={
          signingConfigured
            ? `Public key fingerprint: ${publicKeyFingerprint}. Checkpoints are signed server-side and stored outside SQLite on local disk.`
            : 'LEDGER_SIGNING_PRIVATE_KEY_PEM is not configured in this environment. Checkpoints are explicitly recorded with status UNSIGNED until a signing key is configured server-side.'
        }
      />

      {cpVerifyMessage && (
        <Alert tone="info" title="Latest Checkpoint Verification" message={cpVerifyMessage} />
      )}

      <Panel
        title="Integrity Checkpoints"
        provenanceSummary="Append-only snapshots of the highest verified sequence number and hash, stored separately in ledger-checkpoints/."
        actions={
          canCreateCheckpoint ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => setConfirmCpOpen(true)}
              disabled={!isVerifiedCloud || busy}
              leadingIcon={<KeyRound className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Create checkpoint
            </Button>
          ) : undefined
        }
      >
        {checkpoints.length === 0 ? (
          <p className="text-sm text-[var(--color-text-secondary)]">No checkpoints have been created yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-[var(--color-border-subtle)] text-left text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
                  <th className="py-2 pr-3">Checkpoint ID</th>
                  <th className="py-2 pr-3">Seq</th>
                  <th className="py-2 pr-3">Latest Hash</th>
                  <th className="py-2 pr-3">Signature</th>
                  <th className="py-2 pr-3">Created</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {checkpoints.map((cp) => (
                  <tr key={cp.id} className="border-b border-[var(--color-border-subtle)]">
                    <td className="py-2.5 pr-3 font-mono text-xs">{cp.id}</td>
                    <td className="py-2.5 pr-3 font-mono text-xs">#{cp.highestSequenceNumber}</td>
                    <td className="py-2.5 pr-3 font-mono text-xs">{truncateHash(cp.latestEventHash)}</td>
                    <td className="py-2.5 pr-3">
                      <Badge
                        text={cp.signatureStatus}
                        tone={cp.signatureStatus === 'SIGNED' ? 'success' : 'warning'}
                        size="sm"
                      />
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-[var(--color-text-muted)]">
                      {cp.createdAt.slice(0, 19).replace('T', ' ')}
                    </td>
                    <td className="py-2.5 text-right">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void handleVerifyCheckpoint(cp.id)}
                        disabled={busy}
                        leadingIcon={<ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
                      >
                        Verify
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {isAdmin && (
        <>
          <Panel
            title="Verified Database Backups (Admin)"
            provenanceSummary="Creates a hot SQLite VACUUM INTO snapshot with SHA-256 manifest. Local backups are not immutable by themselves—retain off-host."
            actions={
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void handleCreateBackup()}
                disabled={busy || !isVerifiedCloud}
                leadingIcon={<HardDrive className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Create backup
              </Button>
            }
          >
            {backups.length === 0 ? (
              <p className="text-sm text-[var(--color-text-secondary)]">No ledger backups recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--color-border-subtle)] text-left text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
                      <th className="py-2 pr-3">Backup ID</th>
                      <th className="py-2 pr-3">Seq</th>
                      <th className="py-2 pr-3">SHA-256</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {backups.map((b) => (
                      <tr key={b.id} className="border-b border-[var(--color-border-subtle)]">
                        <td className="py-2.5 pr-3 font-mono text-xs">{b.id}</td>
                        <td className="py-2.5 pr-3 font-mono text-xs">#{b.highestSequenceNumber}</td>
                        <td className="py-2.5 pr-3 font-mono text-xs">{truncateHash(b.sqliteSha256)}</td>
                        <td className="py-2.5 pr-3">
                          <Badge
                            text={b.sqliteIntegrityOk ? b.ledgerVerificationStatus : 'INTEGRITY_FAIL'}
                            tone={b.sqliteIntegrityOk && b.ledgerVerificationStatus === 'VERIFIED' ? 'success' : 'error'}
                            size="sm"
                          />
                        </td>
                        <td className="py-2.5 text-right">
                          <Button variant="tertiary" size="sm" onClick={() => void handleVerifyBackup(b.id)} disabled={busy}>
                            Verify
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <Panel
            title="Integration Outbox & Retry Queue (Admin)"
            provenanceSummary="Shows any source-record ledger writes awaiting retry or flagged as failed."
            actions={
              <Button
                variant="tertiary"
                size="sm"
                onClick={() => void handleRetryOutbox()}
                disabled={busy || outboxItems.length === 0}
                leadingIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Retry pending
              </Button>
            }
          >
            {outboxItems.length === 0 ? (
              <p className="text-sm text-[var(--color-text-secondary)]">No pending or failed outbox entries.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {outboxItems.slice(0, 20).map((item) => (
                  <div key={item.id} className="p-2.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] flex flex-wrap justify-between gap-2">
                    <span className="font-mono">{item.eventType} → {item.sourceType}:{item.sourceRecordId}</span>
                    <Badge text={item.status} tone={item.status === 'COMMITTED' ? 'success' : item.status === 'FAILED' ? 'error' : 'warning'} size="sm" />
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel title="Ledger Security Events (Admin)" provenanceSummary="Recent privileged actions, rejected edits/deletes, and tamper alerts.">
            {securityEvents.length === 0 ? (
              <p className="text-sm text-[var(--color-text-secondary)]">No security events logged yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--color-border-subtle)] text-left uppercase tracking-wide text-[var(--color-text-muted)]">
                      <th className="py-2 pr-3">Action</th>
                      <th className="py-2 pr-3">Category</th>
                      <th className="py-2 pr-3">Outcome</th>
                      <th className="py-2 pr-3">Role</th>
                      <th className="py-2">Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {securityEvents.slice(0, 25).map((ev) => (
                      <tr key={ev.id} className="border-b border-[var(--color-border-subtle)]">
                        <td className="py-2 pr-3 font-mono">{ev.action}</td>
                        <td className="py-2 pr-3">{ev.eventCategory}</td>
                        <td className="py-2 pr-3">
                          <Badge
                            text={ev.outcome}
                            tone={ev.outcome === 'ALLOWED' ? 'success' : ev.outcome === 'DETECTED' ? 'error' : 'warning'}
                            size="sm"
                          />
                        </td>
                        <td className="py-2 pr-3">{ev.actorRole}</td>
                        <td className="py-2 font-mono text-[var(--color-text-muted)]">{ev.createdAt.slice(0, 19).replace('T', ' ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </>
      )}

      <Dialog
        isOpen={confirmCpOpen}
        onClose={() => setConfirmCpOpen(false)}
        title="Create Integrity Checkpoint"
        description="This verifies the entire ledger chain and appends a new checkpoint record and local checkpoint JSON file."
        isBusy={busy}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirmCpOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void handleCreateCheckpoint()} isLoading={busy}>
              Confirm & create checkpoint
            </Button>
          </div>
        }
      >
        <p className="text-sm text-[var(--color-text-secondary)]">
          {signingConfigured
            ? `The checkpoint will be signed using ${signingAlgorithm || 'Ed25519'} and recorded as SIGNED.`
            : 'No signing key is configured on this server; the checkpoint will be explicitly labeled UNSIGNED.'}
        </p>
      </Dialog>
    </div>
  );
};
