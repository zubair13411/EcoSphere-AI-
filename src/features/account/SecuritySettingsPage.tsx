import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { KeyRound, LogOut, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import type { RouteMeta } from '../../app/routeCatalog';
import { Badge, Button, Panel, TextField } from '../../components/ui';
import { assessPassword } from '../../utils/ui';
import { ProviderStatusPanel } from '../auth/ProviderStatusPanel';
import { SettingsLayout } from './SettingsLayout';

export const SecuritySettingsPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { persona, providerCapabilities, sessionStartedAt, signOut } = useAuth();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const strength = newPassword ? assessPassword(newPassword) : null;

  return (
    <SettingsLayout routeMeta={routeMeta} activeTab="security">
      <ProviderStatusPanel
        capabilities={providerCapabilities}
        contextLabel="Passphrase updates and multi-device session revocation require Firebase Authentication."
      />

      <Panel
        title="Update passphrase"
        eyebrow="Passphrase Policy"
        actions={<Badge text="10+ characters" tone="neutral" size="sm" />}
      >
        <div className="space-y-4">
          <p className="type-body-s text-[var(--color-text-secondary)]">
            EcoSphere AI checks passphrases for length (at least 10 characters) without arbitrary symbol
            puzzles. Saving a passphrase update is disabled until Firebase Authentication is configured.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <TextField
              label="Current passphrase"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              disabled={!providerCapabilities.supportsPasswordChange}
            />
            <div />
            <TextField
              label="New passphrase"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              disabled={!providerCapabilities.supportsPasswordChange}
              hint="Minimum 10 characters."
            />
            <TextField
              label="Confirm new passphrase"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={!providerCapabilities.supportsPasswordChange}
            />
          </div>

          {strength && (
            <div className="flex items-center gap-2">
              <Badge
                text={`Strength: ${strength.strength}`}
                tone={strength.strength === 'Strong' ? 'success' : strength.isValid ? 'info' : 'warning'}
                size="sm"
              />
            </div>
          )}

          <Button
            type="button"
            variant="secondary"
            disabled={!providerCapabilities.supportsPasswordChange}
            leadingIcon={<KeyRound className="h-4 w-4" />}
          >
            Update passphrase (requires Firebase Auth)
          </Button>
        </div>
      </Panel>

      <Panel
        title="Active browser session"
        eyebrow="Session Controls"
        actions={<ShieldCheck className="h-4 w-4 text-[var(--color-success)]" aria-hidden="true" />}
      >
        <div className="space-y-4">
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 type-body-s">
            <div>
              <dt className="type-eyebrow text-[var(--color-text-muted)]">Active mode</dt>
              <dd className="mt-1 text-[var(--color-text-primary)] font-medium">
                {persona.label} (Local session)
              </dd>
            </div>
            <div>
              <dt className="type-eyebrow text-[var(--color-text-muted)]">Session started</dt>
              <dd className="mt-1 text-[var(--color-text-primary)]">
                {new Date(sessionStartedAt).toLocaleString()}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[var(--color-border-subtle)]">
            <Button
              type="button"
              variant="danger"
              leadingIcon={<LogOut className="h-4 w-4" />}
              onClick={() => signOut('/')}
            >
              Sign out &amp; clear session
            </Button>

            <Link to="/session-expired?returnTo=%2Fapp%2Fsettings%2Fsecurity">
              <Button type="button" variant="tertiary">
                Inspect Session Expired recovery
              </Button>
            </Link>
          </div>
        </div>
      </Panel>
    </SettingsLayout>
  );
};
