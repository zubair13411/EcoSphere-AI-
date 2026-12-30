import React, { useMemo, useState } from 'react';
import { CloudUpload, CheckCircle2, Trash2, RefreshCw } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { Alert, Badge, Button, ConfirmDialog, Panel } from '../../components/ui';
import {
  clearMigratedLocalReports,
  executeLocalToCloudMigration,
  previewLocalToCloudMigration,
  scanBrowserLocalMigrationCandidates,
  type MigrationExecutionSummary,
  type MigrationPreviewResponse,
} from './migrationService';

export const LocalToCloudMigrationPanel: React.FC = () => {
  const { isDemoMode, firebaseUid, emailVerified, settings } = useAuth();
  const [scanTick, setScanTick] = useState(0);
  const [preview, setPreview] = useState<MigrationPreviewResponse | null>(null);
  const [summary, setSummary] = useState<MigrationExecutionSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const scan = useMemo(() => {
    void scanTick;
    return scanBrowserLocalMigrationCandidates();
  }, [scanTick]);

  const handlePreview = async () => {
    setIsBusy(true);
    setError(null);
    const res = await previewLocalToCloudMigration(scan);
    setIsBusy(false);
    if (!res.ok || !res.preview) {
      setError(res.error || 'Preview failed.');
      return;
    }
    setPreview(res.preview);
  };

  const handleExecute = async () => {
    setIsBusy(true);
    setError(null);
    const res = await executeLocalToCloudMigration(scan, settings);
    setIsBusy(false);
    if (!res.ok || !res.summary) {
      setError(res.error || 'Migration failed.');
      return;
    }
    setSummary(res.summary);
  };

  const handleClearMigrated = () => {
    if (!summary) return;
    clearMigratedLocalReports(summary.migratedReportIds);
    setConfirmClearOpen(false);
    setScanTick((t) => t + 1);
  };

  return (
    <Panel
      eyebrow="Phase 9 Cloud Sync"
      title="Local-to-Cloud Data Migration"
      actions={
        <Badge
          text={isDemoMode ? 'SIGN IN WITH FIREBASE TO SYNC' : 'CLOUD READY'}
          tone={isDemoMode ? 'simulated' : 'info'}
          size="sm"
        />
      }
    >
      <div className="space-y-4">
        <p className="type-body-s text-[var(--color-text-secondary)]">
          Transfer locally authored observation reports and preferences into your authenticated server workspace. Pre-seeded sample fixtures are automatically excluded.
        </p>
        {isDemoMode || !firebaseUid ? (
          <Alert
            tone="info"
            title="Real Firebase authentication required"
            message="You are currently browsing in a local browser workspace. Sign in with a verified Firebase account on /sign-in to migrate eligible local browser records into the backend database."
          />
        ) : !emailVerified ? (
          <Alert
            tone="warning"
            title="Verify email before migration"
            message="Cloud migration requires a verified email address."
          />
        ) : null}

        {error && <Alert tone="error" title="Migration error" message={error} isUrgent />}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)] type-body-s">
          <div>
            <p className="text-[var(--color-text-muted)]">User-authored local reports</p>
            <p className="type-heading-m tabular-nums-lining text-[var(--color-text-primary)]">
              {scan.eligibleReports.length}
            </p>
          </div>
          <div>
            <p className="text-[var(--color-text-muted)]">Excluded sample fixtures</p>
            <p className="type-heading-m tabular-nums-lining text-[var(--color-text-primary)]">
              {scan.excludedDemoReports.length}
            </p>
          </div>
          <div>
            <p className="text-[var(--color-text-muted)]">Local notifications</p>
            <p className="type-heading-m tabular-nums-lining text-[var(--color-text-primary)]">
              {scan.eligibleNotifications.length}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leadingIcon={<RefreshCw className="h-4 w-4" />}
            disabled={isDemoMode || !emailVerified || isBusy}
            onClick={() => void handlePreview()}
          >
            Preview migration &amp; check duplicates
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            leadingIcon={<CloudUpload className="h-4 w-4" />}
            disabled={isDemoMode || !emailVerified || isBusy}
            isLoading={isBusy}
            onClick={() => void handleExecute()}
          >
            Execute cloud migration
          </Button>
        </div>

        {preview && (
          <div className="p-3.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] space-y-1.5 type-body-s">
            <p className="type-label text-[var(--color-text-primary)]">Server Migration Preview</p>
            <p className="text-[var(--color-text-secondary)]">
              Eligible to upload: <strong>{preview.eligibleReports}</strong> report(s) · Already on server (skipped):{' '}
              <strong>{preview.duplicateReports}</strong> · Excluded sample fixtures:{' '}
              <strong>{preview.excludedDemoReports}</strong> · Notifications:{' '}
              <strong>{preview.eligibleNotifications}</strong>
            </p>
          </div>
        )}

        {summary && (
          <div className="p-4 rounded-[var(--radius-s)] border border-[var(--color-success)]/40 bg-[var(--color-bg-success)]/20 space-y-3 type-body-s">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-[var(--color-text-success)]" />
              <span className="type-label text-[var(--color-text-primary)]">
                Migration batch {summary.batchId} complete
              </span>
            </div>
            <p className="text-[var(--color-text-secondary)]">
              Migrated <strong>{summary.migratedReportsCount}</strong> report(s) &amp;{' '}
              <strong>{summary.migratedNotificationsCount}</strong> notification(s). Skipped{' '}
              <strong>{summary.skippedDuplicateIds.length}</strong> duplicate(s), excluded{' '}
              <strong>{summary.excludedDemoIds.length}</strong> sample item(s).
            </p>
            {summary.migratedReportIds.length > 0 && (
              <Button
                type="button"
                variant="danger"
                size="sm"
                leadingIcon={<Trash2 className="h-4 w-4" />}
                onClick={() => setConfirmClearOpen(true)}
              >
                Clear migrated local copies (optional)
              </Button>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        isOpen={confirmClearOpen}
        onClose={() => setConfirmClearOpen(false)}
        onConfirm={handleClearMigrated}
        title="Remove migrated local browser copies?"
        consequence="Your records are now persisted on the EcoSphere server. Clearing local browser copies only removes duplicate localStorage drafts/reports that succeeded in this batch."
        confirmLabel="Clear migrated copies"
        tone="danger"
      />
    </Panel>
  );
};
