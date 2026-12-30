import React, { useState } from 'react';
import { Lock, RotateCcw, ShieldAlert, Trash2 } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { ROLE_LABELS } from '../../app/roles';
import type { RouteMeta } from '../../app/routeCatalog';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  Panel,
  RadioGroup,
  TextArea,
  TextField,
  useToast,
} from '../../components/ui';
import { ProviderStatusPanel } from '../auth/ProviderStatusPanel';
import { SettingsLayout } from './SettingsLayout';

export const AccountSettingsPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const {
    profile,
    roles,
    providerCapabilities,
    submitRoleAccessRequest,
    resetLocalDemoWorkspace,
  } = useAuth();
  const { pushToast } = useToast();

  const [requestedRole, setRequestedRole] = useState<'researcher' | 'reviewer'>('researcher');
  const [rationale, setRationale] = useState('');
  const [roleError, setRoleError] = useState<string | null>(null);
  const [isSubmittingRole, setIsSubmittingRole] = useState(false);

  const [resetDialogOpen, setResetDialogOpen] = useState(false);

  const handleRoleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRoleError(null);
    if (rationale.trim().length < 15) {
      setRoleError('Include a brief explanation of your interest or qualifications (at least 15 characters).');
      return;
    }

    setIsSubmittingRole(true);
    try {
      const res = await submitRoleAccessRequest(requestedRole, rationale);
      if (!res.ok) {
        setRoleError(res.error ?? 'Could not record access request.');
        return;
      }
      setRationale('');
      pushToast({
        tone: 'info',
        message: profile.isDemo
          ? 'Role request saved locally. Administrator approval is required in production.'
          : 'Role access request submitted to platform administrators.',
      });
    } finally {
      setIsSubmittingRole(false);
    }
  };

  return (
    <SettingsLayout routeMeta={routeMeta} activeTab="account">
      {/* Identity & Email */}
      <Panel
        title="Account identity & email"
        eyebrow="Credentials"
        actions={
          <Badge
            text={profile.isDemo ? 'Local Account' : 'Firebase Account'}
            tone="info"
            size="sm"
          />
        }
      >
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <TextField
              label="Current display name"
              value={profile.displayName}
              disabled
              hint="Update your display name on your Profile page."
            />
            <TextField
              label="Account email address"
              value={profile.email || 'No email linked'}
              disabled
              hint="Changing an account email requires re-authentication and Firebase Auth verification."
            />
          </div>

          <ProviderStatusPanel
            capabilities={providerCapabilities}
            contextLabel="Email updates require a configured Firebase Authentication project."
          />

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="secondary"
              disabled={!providerCapabilities.supportsRealAuth}
              leadingIcon={<Lock className="h-4 w-4" />}
            >
              Change email (requires Firebase Auth)
            </Button>
          </div>
        </div>
      </Panel>

      {/* Role Status & Access Request */}
      <Panel
        title="Assigned roles & access request"
        eyebrow="Role Governance"
        actions={<Badge text="Read-only roles" tone="neutral" size="sm" />}
      >
        <div className="space-y-5">
          <div className="space-y-2">
            <p className="type-label text-[var(--color-text-primary)]">Currently assigned roles</p>
            <div className="flex flex-wrap gap-2">
              {roles.map((r) => (
                <Badge key={r} text={ROLE_LABELS[r]} tone="info" size="md" />
              ))}
            </div>
            <p className="type-body-s text-[var(--color-text-muted)]">
              Roles cannot be changed from profile or settings forms. Requests are reviewed by platform administrators.
            </p>
          </div>

          {profile.roleAccessRequest && (
            <Alert
              tone="info"
              title={`Recorded request: ${ROLE_LABELS[profile.roleAccessRequest.requestedRole]} (${profile.roleAccessRequest.status ?? (profile.isDemo ? 'Local Draft' : 'PENDING')})`}
              message={`Recorded at ${new Date(profile.roleAccessRequest.requestedAt).toLocaleString()} — "${profile.roleAccessRequest.rationale}".`}
            />
          )}

          <form
            onSubmit={handleRoleRequestSubmit}
            className="space-y-4 pt-4 border-t border-[var(--color-border-subtle)]"
            noValidate
          >
            <RadioGroup
              label="Request elevated workspace access (optional)"
              name="requestedRole"
              value={requestedRole}
              onChange={(val) => setRequestedRole(val as 'researcher' | 'reviewer')}
              options={[
                {
                  value: 'researcher',
                  label: 'Researcher access',
                  description: 'Explore IoT sensor inventories, methodology exports, and publish research items.',
                },
                {
                  value: 'reviewer',
                  label: 'Data Reviewer access',
                  description: 'Participate in the TS-1 verification queue and review submitted observations.',
                },
              ]}
            />

            <TextArea
              label="Context for request"
              maxLength={400}
              value={rationale}
              onChange={(e) => setRationale(e.target.value)}
              placeholder="Briefly describe your environmental study focus, watershed familiarity, or review experience."
              error={roleError ?? undefined}
            />

            <Button type="submit" variant="secondary" isLoading={isSubmittingRole}>
              Record access request
            </Button>
          </form>
        </div>
      </Panel>

      {/* Section F — Account Management & Deletion */}
      <Panel
        title="Account management & data deletion"
        eyebrow="Account Lifecycle"
        actions={<ShieldAlert className="h-4 w-4 text-[var(--color-warning)]" aria-hidden="true" />}
      >
        <div className="space-y-5">
          <div className="p-4 rounded-[var(--radius-m)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)] space-y-2">
            <p className="type-heading-s text-[var(--color-text-primary)]">
              What happens when a real account is deleted
            </p>
            <ul className="list-disc pl-5 space-y-1.5 type-body-s text-[var(--color-text-secondary)]">
              <li>
                Your account credentials, email address, display name, and private drafts are permanently erased.
              </li>
              <li>
                Already reviewed observations and published research datasets remain{' '}
                <strong>anonymised without your identity</strong> so scientific baselines stay intact.
              </li>
            </ul>
          </div>

          <Alert
            tone="warning"
            title="Cloud account deletion is unavailable in this prototype"
            message="Because Firebase Authentication and server persistence are not configured, permanent cloud account deletion cannot run here. We never pretend an account was deleted."
          />

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[var(--color-border-subtle)]">
            <Button
              type="button"
              variant="danger"
              disabled
              leadingIcon={<Trash2 className="h-4 w-4" />}
            >
              Delete cloud account (unavailable)
            </Button>

            <Button
              type="button"
              variant="secondary"
              leadingIcon={<RotateCcw className="h-4 w-4" />}
              onClick={() => setResetDialogOpen(true)}
            >
              Reset local browser workspace data
            </Button>
          </div>
        </div>
      </Panel>

      <ConfirmDialog
        isOpen={resetDialogOpen}
        onClose={() => setResetDialogOpen(false)}
        onConfirm={() => {
          setResetDialogOpen(false);
          resetLocalDemoWorkspace();
        }}
        title="Reset local browser workspace data?"
        consequence="This clears your locally saved profile overrides, onboarding draft, and workspace preferences stored in this browser, and signs you out to the public visitor view."
        confirmLabel="Reset local workspace data"
        cancelLabel="Cancel"
        tone="danger"
        requiredText="RESET"
      />
    </SettingsLayout>
  );
};
